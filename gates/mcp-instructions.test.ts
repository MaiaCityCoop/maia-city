// G-12 (I-13, I-28) Every agent session gets its instructions from live: the MCP's initialize
// result carries the active global guidelines in full and points to gate.list for the measured
// gates (CI enforces those and names a failing one, so they are not restated).
// v3 (I-73): a guideline, or a new wording of one, is active once its intent's PR merges.
import { beforeAll, expect, test } from 'bun:test';
import type { User } from '../api/identity';
import { activeGate } from '../test/helpers/active-gate';
import { b64, gateDef } from '../test/helpers/fixtures';
import { useLocal } from '../test/helpers/local';

let handleMcp: (req: Request, user: User) => Promise<Response>;
const admin: User = {
	id: 'u-admin',
	name: 'Ada',
	role: 'admin',
	liveRole: 'admin',
	agent: true,
	client: 'Claude Code'
};
const { run } = useLocal('gate-instr', { as: admin });

beforeAll(async () => {
	({ handleMcp } = await import('../api/mcp'));
});

const def = (title: string, runner: string, scope: string, source: string) =>
	gateDef(`gates/${title.length}.md`, {
		title,
		runner,
		scope,
		source: { base64: b64(source), contentType: 'text/markdown' }
	});
const define = (title: string, runner: string, scope: string, source: string, activate = true) =>
	activate
		? activeGate(admin, def(title, runner, scope, source))
		: run('gate.define', def(title, runner, scope, source), admin);

async function instructions(): Promise<string> {
	const res = await handleMcp(
		new Request('http://localhost/mcp', {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				accept: 'application/json, text/event-stream'
			},
			body: JSON.stringify({
				jsonrpc: '2.0',
				id: 1,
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
	const body = (await res.json()) as { result: { instructions?: string } };
	return body.result.instructions ?? '';
}

test('initialize carries every active global guideline in full and points to the measured gates', async () => {
	await define(
		'Write everything into the intent',
		'review',
		'global',
		'# Intent first\n\nEvery decision becomes a trace record.'
	);
	await define('Ops keep their contract', 'test', 'global', 'test source');
	await define('Only for one intent', 'review', 'referenced', 'referenced guideline text');
	await define('Not yet active', 'review', 'global', 'draft guideline text', false);

	const text = await instructions();
	expect(text).toContain('Write everything into the intent');
	expect(text).toContain('Every decision becomes a trace record.');
	expect(text).toContain('gate.list');
	expect(text).not.toContain('Only for one intent');
	expect(text).not.toContain('referenced guideline text');
	expect(text).not.toContain('draft guideline text');
	expect(text).toContain('search');
	expect(text).toContain('execute');
	expect(text.length).toBeLessThan(20000);
});

test('a new guideline version changes the instructions once its intent merges', async () => {
	const g = await define('Changing rule', 'review', 'global', 'first wording');
	expect(await instructions()).toContain('first wording');
	await activeGate(admin, {
		...def('Changing rule', 'review', 'global', 'second wording'),
		id: g.id,
		spec: { path: 'gates/13.md' }
	});
	const text = await instructions();
	expect(text).toContain('second wording');
	expect(text).not.toContain('first wording');
});
