// G (I-215) A new delegation to Claude starts its own cloud session, fired by live. 2026-12-09:
// Samuel wanted no local machine in the loop and the trigger to be the board's own state, not
// GitHub. So delegating an intent to Claude fires the Maia cloud worker routine (Claude Code
// routines' API trigger) once, through the one egress, with the token from the one secrets door,
// and the intent's id in the fire text; the trace links the session. Without a token (next, tests,
// a laptop) nothing is fired; a refused fire is said on the intent, never retried, and never undoes
// the delegation.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import type { User } from '../api/identity';

const admin: User = { id: 'u-fire', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
let run: (name: string, input: object) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let stop = async () => {};
let FIRE_URL = '';

const realFetch = globalThis.fetch;
type Sent = { url: string; auth: string | null; beta: string | null; body: { text?: string } };
const sent: Sent[] = [];
let answer: () => Response = () =>
	Response.json({
		type: 'routine_fire',
		claude_code_session_id: 'session_01TEST',
		claude_code_session_url: 'https://claude.ai/code/session_01TEST'
	});

beforeAll(async () => {
	globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
		const href = String(url instanceof Request ? url.url : url);
		if (!href.startsWith('https://api.anthropic.com/')) return realFetch(url as never, init);
		const headers = new Headers(init?.headers);
		sent.push({
			url: href,
			auth: headers.get('authorization'),
			beta: headers.get('anthropic-beta'),
			body: JSON.parse(String(init?.body ?? '{}'))
		});
		return answer();
	}) as typeof fetch;
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-cloud-worker-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input) => ops.runOp(name, input, admin);
	({ FIRE_URL } = await import('../api/cloud-worker'));
});
afterAll(async () => {
	globalThis.fetch = realFetch;
	delete process.env.CLAUDE_WORKER_TOKEN;
	await stop();
});
beforeEach(() => {
	sent.length = 0;
	process.env.CLAUDE_WORKER_TOKEN = 'sk-ant-oat01-test-token';
});

/** A fresh idea and its name. */
async function idea(title: string) {
	const { id } = (await run('intent.create', { title })) as { id: string };
	const { name } = (await run('intent.get', { intent: id })) as { name: string };
	return { id, name };
}
const titles = async (id: string) =>
	((await run('intent.get', { intent: id })) as { trace: { title: string; summary?: string }[] })
		.trace;

test('delegating to Claude fires the cloud worker once, with the intent, and links its session', async () => {
	const i = await idea('Fire me');
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(sent).toHaveLength(1);
	expect(sent[0].url).toBe(FIRE_URL);
	expect(sent[0].url).toMatch(
		/^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_\w+\/fire$/
	);
	expect(sent[0].auth).toBe('Bearer sk-ant-oat01-test-token');
	expect(sent[0].beta).toBe('experimental-cc-routine-2026-04-01');
	expect(sent[0].body.text).toBe(`intent: ${i.name} (${i.id})`);
	const trace = await titles(i.id);
	const started = trace.find((t) => t.title === `Cloud worker started for ${i.name}`);
	expect(started?.summary).toContain('https://claude.ai/code/session_01TEST');

	// Delegated again while it still is: no second session.
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(sent).toHaveLength(1);
	// Taken back and delegated anew: a new delegation, a new session.
	await run('intent.delegate', { intent: i.id, to: null });
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(sent).toHaveLength(2);
});

test('without a worker token nothing is fired and nothing is said', async () => {
	delete process.env.CLAUDE_WORKER_TOKEN;
	const i = await idea('No token here');
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(sent).toHaveLength(0);
	expect((await titles(i.id)).some((t) => t.title.startsWith('Cloud worker'))).toBe(false);
});

test('a refused fire is said on the intent, tried once, and the delegation stands', async () => {
	answer = () => Response.json({ error: { type: 'rate_limit_error' } }, { status: 429 });
	const i = await idea('Over the limit');
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(sent).toHaveLength(1);
	const trace = await titles(i.id);
	expect(trace.some((t) => t.title === `Cloud worker not started for ${i.name}`)).toBe(true);
	const { delegate_to } = (await run('intent.get', { intent: i.id })) as { delegate_to: string };
	expect(delegate_to).toBe('claude');
});
