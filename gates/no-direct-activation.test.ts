// G (I-73) A gate changes only through an intent's PR. 2026-12-07's red next came from gate
// versions activated by a button before their code had merged. Since I-14 the judge activates and
// retires what an intent proposed when its PR merges, so the side paths go: no gate.activate, no
// gate.retire or new version without an intent, no approvals waiting for a person, no buttons for
// them in the gate viewer. A new gate is active once the judge applies its PR, never before; one
// defined without an intent stays a draft.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

/* eslint-disable @typescript-eslint/no-explicit-any */
let ops: any;
let stop = async () => {};
const person = { id: 'u-p', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
const run = (name: string, input: object = {}): Promise<any> => ops.runOp(name, input, person);
const main = { sha: 'c'.repeat(40), ref: 'refs/heads/main', pr: null, event: 'push', runId: 'm1' };
const def = (more: object = {}) => ({
	title: 'Holds',
	runner: 'test',
	spec: { path: 'gates/holds.test.ts' },
	rule: '== 1',
	strength: 'tested',
	scope: 'global',
	source: { base64: Buffer.from('// holds').toString('base64') },
	...more
});

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	stop = (
		await startLocal({
			dataDir: 'memory://',
			apiUrl: 'http://localhost:0',
			filesDir: `/tmp/maia-no-direct-${process.pid}`
		})
	).stop;
	ops = await import('../api/ops');
});
afterAll(() => stop());

test('there is no op that activates a gate by hand', async () => {
	const names = ops.catalog().map((o: any) => o.name);
	expect(names).not.toContain('gate.activate');
	await expect(run('gate.activate', { id: 'G-1', def_hash: 'a'.repeat(64) })).rejects.toThrow(
		'unknown_op'
	);
});

test('a gate changes and retires only on an intent, even by a person', async () => {
	const draft = await run('gate.define', def());
	expect((await run('gate.get', { id: draft.id })).state).toBe('draft');
	await expect(run('gate.define', def({ id: draft.id, rule: '== 2' }))).rejects.toThrow(
		'bad_input'
	);
	await expect(run('gate.retire', { id: draft.id })).rejects.toThrow('bad_input');
});

test('nothing waits for a person to approve a gate', async () => {
	const d = await run('decision.list');
	expect(d).not.toHaveProperty('gates');
	expect(Array.isArray(d.intents)).toBe(true);
});

test('a new gate is a draft until the judge applies its PR', async () => {
	const i = await run('intent.create', { title: 'Adds a gate' });
	await run('intent.update', { intent: i.id, pr_number: 73 });
	const source = { base64: Buffer.from('// added').toString('base64') };
	const g = await run('gate.define', def({ intent: i.id, source }));
	expect((await run('gate.get', { id: g.id })).state).toBe('draft');
	await ops.runCiOp('gate.apply', { pr: 73 }, main);
	const after = await run('gate.get', { id: g.id });
	expect(after.state).toBe('active');
	expect(after.def_hash).toBe(g.def_hash);
});

test('the gate viewer and the board offer no approve or retire buttons', () => {
	const view = readFileSync(new URL('../src/lib/GateView.svelte', import.meta.url), 'utf8');
	expect(view.includes("'gate.activate'")).toBe(false);
	expect(view.includes("'gate.retire'")).toBe(false);
	const board = readFileSync(new URL('../src/lib/IntentBoard.svelte', import.meta.url), 'utf8');
	expect(board.includes('waits for approval')).toBe(false);
	const mod = readFileSync(new URL('../mods/maia/hooks/register.tsx', import.meta.url), 'utf8');
	expect(mod.includes('gate.activate')).toBe(false);
});
