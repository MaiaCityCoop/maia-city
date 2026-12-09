// I-58: the board flow. An idea is not claimable; delegated, it waits under Waiting until an
// agent claims it; claimed, it sits under Define while the agent defines it; from the moment it
// builds it is Working: the claim holder's move to defined goes on to working, and an open PR
// always means working. Seen 2026-12-07: I-50 to I-55 sat in Define with their PRs open.
import { afterAll, beforeAll, expect, test } from 'bun:test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let runOp: (name: string, input: unknown, user: any) => Promise<any>;
let stop = async () => {};
const ada = { id: 'u-flow-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
const bob = { id: 'u-flow-bob', name: 'Bob', role: 'admin', liveRole: 'admin', agent: false };
const run = (name: string, input: unknown, user = ada) => runOp(name, input, user);

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-board-flow-${process.pid}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
});
afterAll(() => stop());

const state = async (id: string) => (await run('intent.get', { intent: id })).state;
const moves = async (id: string) =>
	(await run('intent.get', { intent: id })).trace
		.filter((t: { kind: string }) => t.kind === 'state')
		.map((t: { title: string; description: string }) => `${t.title}: ${t.description}`);

/** An idea with everything intent.move needs to leave idea. */
async function readyIdea(title: string) {
	const i = await run('intent.create', { title });
	const gate = await run('gate.define', {
		title: `${title} gate`,
		runner: 'test',
		strength: 'tested',
		spec: { path: 'gates/x.test.ts' },
		rule: '== 1',
		source: { base64: 'eA==' }
	});
	await run('intent.require', { intent: i.id, gate: gate.id });
	await run('intent.update', {
		intent: i.id,
		research: 'r',
		// v2 (I-62): the claim holder lists the files it will touch.
		goal: `g\n\n## First principles\n\nCuts nothing.\n\n## Touches\n\n- \`flow/${title.replace(/\W+/g, '-')}.md\``
	});
	await run('todo.add', { intent: i.id, title: 't' });
	return i;
}

test('columns: Idea, Waiting while delegated, Define while claimed, then by state', async () => {
	const { columnOf, COLUMN_LABEL } = await import('../src/lib/stages.ts');
	expect(columnOf({ state: 'idea', delegate_to: null }, false)).toBe('idea');
	expect(columnOf({ state: 'idea', delegate_to: 'claude' }, false)).toBe('delegated');
	expect(columnOf({ state: 'idea', delegate_to: 'claude' }, true)).toBe('defined');
	expect(columnOf({ state: 'defined', delegate_to: null }, false)).toBe('defined');
	expect(columnOf({ state: 'working', delegate_to: null }, true)).toBe('working');
	expect([COLUMN_LABEL.delegated, COLUMN_LABEL.defined]).toEqual(['Waiting', 'Define']);
});

test('the claim holder defining an idea moves it on to working', async () => {
	const i = await readyIdea('Defined by its holder');
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	await run('intent.claim', { intent: i.id });
	await run('intent.move', { intent: i.id, state: 'defined' });
	expect(await state(i.id)).toBe('working');
	expect((await moves(i.id)).sort()).toEqual([
		'defined -> working: Defined by its claim holder',
		'idea -> defined: '
	]);
});

test('anyone else defining it leaves it in defined', async () => {
	const free = await readyIdea('Defined with no claim');
	await run('intent.move', { intent: free.id, state: 'defined' });
	expect(await state(free.id)).toBe('defined');

	const held = await readyIdea('Held by Ada, defined by Bob');
	await run('intent.delegate', { intent: held.id, to: 'claude' });
	await run('intent.claim', { intent: held.id });
	// I-201: while Ada holds it, Bob may not define it at all.
	await expect(run('intent.move', { intent: held.id, state: 'defined' }, bob)).rejects.toThrow(
		'claimed'
	);
	expect(await state(held.id)).toBe('idea');
});

test('an open PR on a defined intent means working; other updates leave the state', async () => {
	const i = await run('intent.create', { title: 'Built without a claim', state: 'defined' });
	await run('intent.update', { intent: i.id, title: 'Renamed', branch: 'aven/x' });
	expect(await state(i.id)).toBe('defined');
	await run('intent.update', { intent: i.id, pr_number: null });
	expect(await state(i.id)).toBe('defined');
	await run('intent.update', { intent: i.id, pr_number: 5801 });
	expect(await state(i.id)).toBe('working');
	expect(await moves(i.id)).toEqual(['defined -> working: PR #5801 opened']);

	const merged = await run('intent.create', { title: 'Already merged', state: 'merged' });
	await run('intent.update', { intent: merged.id, pr_number: 5802 });
	expect(await state(merged.id)).toBe('merged');
});
