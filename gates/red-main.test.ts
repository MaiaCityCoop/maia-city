// G-21 (I-10) A red main sends the guilty intent back to working, with a trace record that
// names the failing gates and how to revert; the last green commit of main is known.
// v2 (I-73): the probe gate is activated and retired through merged intents.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { activeGate, retiredGate } from '../test/helpers/active-gate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let runOp: (name: string, input: unknown, user: any) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let runCiOp: (name: string, input: unknown, ci: any) => Promise<any>;
let stop = async () => {};
const admin = { id: 'u-admin', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-red-${process.pid}`
	});
	stop = local.stop;
	({ runOp, runCiOp } = await import('../api/ops'));
});
afterAll(() => stop());

const push = (branch: string, sha: string) => ({
	sha,
	ref: `refs/heads/${branch}`,
	pr: null,
	event: 'push',
	runId: 'r'
});
const run = (name: string, input: object) => runOp(name, input, admin);
const b64 = (s: string) => Buffer.from(s).toString('base64');

test('the last green commit of main is the newest one whose verdicts all passed', async () => {
	const g = await activeGate(admin, {
		title: 'Red main probe',
		runner: 'metric',
		scope: 'global',
		spec: { path: 'gates/probe.ts' },
		rule: '== 0',
		strength: 'measured',
		source: { base64: b64('probe') }
	});
	const report = (sha: string, value: number) =>
		runCiOp('gate.report', { gate_id: g.id, def_hash: g.def_hash, value }, push('main', sha));
	expect((await runCiOp('state.last_green', {}, push('main', '9'.repeat(40)))).sha).toBeNull();
	await report('1'.repeat(40), 0);
	await report('2'.repeat(40), 0);
	await report('3'.repeat(40), 1);
	expect((await runCiOp('state.last_green', {}, push('main', '4'.repeat(40)))).sha).toBe(
		'2'.repeat(40)
	);
	await retiredGate(admin, g.id);
});

test('state.red moves the guilty intent back to working with the revert recipe', async () => {
	const { id } = await run('intent.create', {
		title: 'Breaks main',
		goal: '## First principles\nKeep it small.',
		research: 'r'
	});
	await run('todo.add', { intent: id, title: 't' });
	const g = await run('gate.define', {
		title: 'own gate',
		runner: 'test',
		spec: { path: 'gates/own.test.ts' },
		rule: '== 1',
		strength: 'tested',
		source: { base64: b64('own') }
	});
	await run('intent.require', { intent: id, gate: g.id });
	await run('intent.move', { intent: id, state: 'working' });
	await run('intent.update', { intent: id, pr_number: 91 });
	const sha = 'a'.repeat(40);
	await runCiOp('state.merged', { pr: 91 }, push('main', sha));

	const r = await runCiOp(
		'state.red',
		{ pr: 91, sha, gates: ['G-1', 'G-2'] },
		push('main', 'b'.repeat(40))
	);
	const i = await run('intent.get', { intent: id });
	expect(r.moved).toEqual([i.name]);
	expect(i.state).toBe('working');
	expect(i.merge_sha).toBeNull();
	const red = i.trace.find((t: { kind: string }) => t.kind === 'blocked');
	expect(red.title).toContain('G-1');
	expect(red.title).toContain('G-2');
	expect(red.summary).toContain(`git revert ${sha}`);
	expect(i.trace[0]).toMatchObject({ kind: 'state', title: 'merged -> working' });
});

test('only a push to main may blame, and only a delivered intent moves', async () => {
	const pr = {
		sha: 'c'.repeat(40),
		ref: 'refs/pull/5/merge',
		pr: 5,
		event: 'pull_request',
		runId: 'r'
	};
	const blame = { pr: 91, sha: 'a'.repeat(40), gates: ['G-1'] };
	await expect(runCiOp('state.red', blame, pr)).rejects.toThrow();
	await expect(runCiOp('state.red', blame, push('next', 'd'.repeat(40)))).rejects.toThrow();
	await expect(run('state.red', blame)).rejects.toThrow('forbidden');
	const none = await runCiOp(
		'state.red',
		{ pr: 99999, sha: 'e'.repeat(40), gates: ['G-1'] },
		push('main', 'f'.repeat(40))
	);
	expect(none.moved).toEqual([]);
});
