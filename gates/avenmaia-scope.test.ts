// G-48 (I-176) avenMAIA coordinates and defines, as her person may. Before 2026-12-09 she did not
// define (I-12, I-42): goals, todos, gates and moves past idea were refused to her as
// not_for_avenmaia. The admin, 2026-12-09: "avenMAIA should be a subset of the authenticated
// account - like full intent and resource management". Through her execute tool she now creates,
// delegates and messages, writes goals and research, adds todos, requires gates and moves an intent
// to any state; what is outside her group (gate.define) is refused with authorize's own code, and a
// refusal still ends her turn without asking the model again (I-42).
import { afterAll, beforeAll, expect, test } from 'bun:test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let runOp: (name: string, input: unknown, user: any) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let setAiGateway: (g: any) => void;
let stop = async () => {};
const admin = { id: 'u-admin', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	process.env.REDPILL_API_KEY = 'rp-test';
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-scope-${process.pid}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
	({ setAiGateway } = await import('../api/ai'));
});
afterAll(() => stop());

type Msg = { role: string; content: string | null };
const call = (id: string, calls: unknown[]) => ({
	role: 'assistant',
	content: null,
	tool_calls: [
		{ id, type: 'function', function: { name: 'execute', arguments: JSON.stringify({ calls }) } }
	]
});

/**
 * avenMAIA asks for `calls` once, then would say done. Returns what execute answered her, how often
 * the model was asked, and her reply.
 */
async function maiaRuns(calls: unknown[]) {
	const seen: { messages: Msg[] }[] = [];
	const turns = [call('c1', calls), { role: 'assistant', content: 'done' }];
	let i = 0;
	setAiGateway({
		chat: async (o: { messages: Msg[] }) => (seen.push(o), { message: turns[i++], verified: true })
	});
	const out = await runOp('maia.chat', { message: 'go' }, admin);
	const step = (out.steps as { ok: boolean }[]).at(-1);
	return { ok: step?.ok, asked: seen.length, reply: out.reply as string };
}

test('she creates an idea, delegates it and messages it', async () => {
	await maiaRuns([{ op: 'intent.create', input: { title: 'An idea from avenMAIA' } }]);
	const idea = (await runOp('intent.list', {}, admin)).find(
		(i: { title: string }) => i.title === 'An idea from avenMAIA'
	);
	const r = await maiaRuns([
		{ op: 'intent.delegate', input: { intent: idea.id, to: 'claude' } },
		{ op: 'intent.message', input: { intent: idea.id, body: 'Please build this.' } }
	]);
	expect(r.ok).toBe(true);
});

test('she defines: goal, research, a todo, a required gate, and moves it on', async () => {
	const idea = await runOp('intent.create', { title: 'Define me' }, admin);
	const gate = await runOp(
		'gate.define',
		{
			title: 'x',
			runner: 'test',
			strength: 'tested',
			spec: { path: 'gates/x.test.ts' },
			rule: '== 1',
			source: { base64: 'eA==' }
		},
		admin
	);
	const goal = '## First principles\n\nCuts the old path.\n\n## Touches\n\n- api/x.ts';
	const r = await maiaRuns([
		{ op: 'intent.update', input: { intent: idea.id, goal, research: 'Read the code.' } },
		{ op: 'todo.add', input: { intent: idea.id, title: 'Write it' } },
		{ op: 'intent.require', input: { intent: idea.id, gate: gate.id } },
		{ op: 'intent.move', input: { intent: idea.id, state: 'defined' } }
	]);
	expect(r.ok).toBe(true);
	const got = await runOp('intent.get', { intent: idea.id }, admin);
	expect([got.state, got.research]).toEqual(['defined', 'Read the code.']);
	const archived = await maiaRuns([
		{ op: 'intent.move', input: { intent: idea.id, state: 'archived' } }
	]);
	expect(archived.ok).toBe(true);
	expect((await runOp('intent.get', { intent: idea.id }, admin)).state).toBe('archived');
});

test('outside her group she is refused with authorize code, and the refusal ends her turn', async () => {
	const r = await maiaRuns([
		{
			op: 'gate.define',
			input: {
				title: 'x',
				runner: 'test',
				strength: 'tested',
				spec: { path: 'gates/x.test.ts' },
				rule: '== 1',
				source: { base64: 'eA==' }
			}
		}
	]);
	expect(r.asked).toBe(1);
	expect(r.reply).toMatch(/gate\.define \(forbidden\)/);
	expect(r.reply).not.toContain('not_for_avenmaia');
});
