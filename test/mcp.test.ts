// The MCP as an agent sees it: search the catalog, execute JSON plans, roles enforced.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { User } from '../api/identity';

let handleMcp: (req: Request, user: User) => Promise<Response>;
let stop = async () => {};
const admin: User = { id: 'u-admin', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
const traveler: User = {
	id: 'u-trav',
	name: 'Tom',
	role: 'traveler',
	liveRole: 'traveler',
	agent: true
};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-mcp-${Date.now()}`
	});
	stop = local.stop;
	({ handleMcp } = await import('../api/mcp'));
});
afterAll(() => stop());

let nextId = 1;
async function call(user: User, name: string, args: Record<string, unknown>) {
	const res = await handleMcp(
		new Request('http://localhost/mcp', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				accept: 'application/json, text/event-stream'
			},
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: nextId++,
				method: 'tools/call',
				params: { name, arguments: args }
			})
		}),
		user
	);
	const body = (await res.json()) as { result: { content: { text: string }[]; isError?: boolean } };
	return { isError: body.result.isError ?? false, data: JSON.parse(body.result.content[0].text) };
}

test('tools/list offers exactly search and execute', async () => {
	const res = await handleMcp(
		new Request('http://localhost/mcp', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				accept: 'application/json, text/event-stream'
			},
			body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'tools/list' })
		}),
		admin
	);
	const { result } = (await res.json()) as { result: { tools: { name: string }[] } };
	expect(result.tools.map((t) => t.name).sort()).toEqual(['execute', 'search']);
});

test('search lists ops with roles and input schemas, without browser plumbing', async () => {
	const { data } = await call(admin, 'search', {});
	const names = data.operations.map((o: { name: string }) => o.name);
	expect(names).toContain('intent.create');
	expect(names).not.toContain('intent.live');
	expect(
		data.operations.find((o: { name: string }) => o.name === 'intent.create').input.properties.title
	).toBeTruthy();
	expect((await call(admin, 'search', { query: 'trace' })).data.operations.length).toBeGreaterThan(
		0
	);
});

test('execute runs a plan in order and returns txids', async () => {
	const { isError, data } = await call(admin, 'execute', {
		calls: [{ op: 'intent.create', input: { title: 'From an agent' } }, { op: 'intent.list' }]
	});
	expect(isError).toBe(false);
	const created = data.results[0].result;
	expect(created.txid).toMatch(/^\d+$/);
	expect(data.results[1].result.some((c: { title: string }) => c.title === 'From an agent')).toBe(
		true
	);

	const moved = await call(admin, 'execute', {
		calls: [{ op: 'intent.move', input: { intent: created.id, state: 'archived' } }]
	});
	expect(moved.isError).toBe(false);
});

test('roles hold for agents: a traveler can neither read nor write', async () => {
	const denied = await call(traveler, 'execute', {
		calls: [{ op: 'intent.list' }, { op: 'intent.create', input: { title: 'nope' } }]
	});
	expect(denied.isError).toBe(true);
	expect(denied.data.stoppedAt).toBe(0);
	expect(denied.data.results[0].error).toBe('forbidden');
	const plan = await call(admin, 'execute', {
		calls: [{ op: 'intent.list' }, { op: 'resource.library' }]
	});
	expect(plan.isError).toBe(false);
});

test('initialize issues a session id; later requests keep the one they send', async () => {
	const init = await handleMcp(
		new Request('http://localhost/mcp', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				accept: 'application/json, text/event-stream'
			},
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 9,
				method: 'initialize',
				params: {
					protocolVersion: '2025-06-18',
					capabilities: {},
					clientInfo: { name: 't', version: '1' }
				}
			})
		}),
		admin
	);
	expect(init.headers.get('mcp-session-id')).toMatch(/^[0-9a-f-]{36}$/);
	const later = await handleMcp(
		new Request('http://localhost/mcp', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				accept: 'application/json, text/event-stream',
				'mcp-session-id': 'kept-1'
			},
			body: JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/list' })
		}),
		admin
	);
	expect(later.status).toBe(200);
	expect(later.headers.get('mcp-session-id')).toBeNull();
});

test('bad input and unknown ops are reported, not run', async () => {
	expect(
		(await call(admin, 'execute', { calls: [{ op: 'intent.create', input: {} }] })).data.results[0]
			.error
	).toMatch(/^bad_input/);
	expect(
		(await call(admin, 'execute', { calls: [{ op: 'db.drop_everything' }] })).data.results[0].error
	).toBe('unknown_op');
});
