// I-61: every card with an open PR says why it waits.
import { afterAll, expect, test } from 'bun:test';

/* eslint-disable @typescript-eslint/no-explicit-any */
let stop = async () => {};
afterAll(() => stop());

const green = ['ci', 'gates / gates', 'maia judge'].map((name) => ({ name, state: 'passed' }));
const pr = { conflict: false, review: false, queued: false, checks: green };
const check = (state: string) => [{ name: 'ci', state }, ...green.slice(1)];

test('each blocker is named, and no open PR is without a reason', async () => {
	const { waitingReason } = await import('../src/lib/waiting');
	const cases: [any, RegExp][] = [
		[{ ...pr, conflict: true }, /merge conflict/],
		[{ ...pr, review: true }, /person.*approv/],
		[{ ...pr, checks: check('failed') }, /failed: ci/],
		[{ ...pr, queued: true }, /queued/],
		[{ ...pr, checks: check('running') }, /running: ci/],
		[{ ...pr, checks: green.slice(1) }, /missing: ci/],
		[pr, /passed/],
		[undefined, /not read/]
	];
	for (const [facts, says] of cases) expect(waitingReason(facts, null)).toMatch(says);
	expect(waitingReason(pr, 'Which colour?')).toMatch(/person.*decision/);
});

test('live reads the facts of every open PR, and the card shows the reason', async () => {
	const { startLocal } = await import('../api/local');
	const filesDir = `/tmp/maia-waiting-${process.pid}`;
	stop = (await startLocal({ dataDir: 'memory://', apiUrl: 'http://localhost:0', filesDir })).stop;
	const ops: any = await import('../api/ops');
	const { setForge } = (await import('../api/forge')) as any;
	const admin = { id: 'u-a', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
	const run = (name: string, input: object = {}): any => ops.runOp(name, input, admin);

	const open = await run('intent.create', { title: 'Open' });
	await run('intent.update', { intent: open.id, pr_number: 7 });
	await run('intent.create', { title: 'No PR' });
	const asked: number[][] = [];
	setForge({
		pulls: async (n: number[]) => {
			asked.push(n);
			return { 7: { ...pr, conflict: true } };
		}
	});
	const status = await run('intent.pr_status');
	expect(asked).toEqual([[7]]);
	expect(status[open.id]).toMatchObject({ conflict: true });
	expect(Object.keys(status)).toEqual([open.id]);

	const board = await Bun.file('src/lib/IntentBoard.svelte').text();
	expect(board).toContain('intent.pr_status');
	expect(board).toContain('waitingReason(');
});
