// I-94: a run is measured with the gate versions its commit's code goes with, and the judge takes
// the version it pinned to the run even when a merge replaced it meanwhile.
import { afterAll, expect, test } from 'bun:test';
import { activeGate } from '../test/helpers/active-gate';

/* eslint-disable @typescript-eslint/no-explicit-any */
let stop = async () => {};
afterAll(() => stop());

const sha = (c: string) => c.repeat(40);

test('older commits keep the older version, and a pinned report is never stale', async () => {
	const { startLocal } = await import('../api/local');
	const filesDir = `/tmp/maia-where-${process.pid}`;
	stop = (await startLocal({ dataDir: 'memory://', apiUrl: 'http://localhost:0', filesDir })).stop;
	const ops: any = await import('../api/ops');
	const { setForge } = await import('../api/forge');
	const admin = { id: 'u-w', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
	const run = (name: string, input: object): any => ops.runOp(name, input, admin);

	// main holds a, b, c in that order; "old" branched before b.
	const held: Record<string, string[]> = {
		main: [sha('c'), sha('b'), sha('a')],
		[sha('c')]: [sha('c'), sha('b'), sha('a')],
		[sha('b')]: [sha('b'), sha('a')],
		[sha('0')]: [sha('0'), sha('a')]
	};
	setForge({
		check: async () => {},
		pulls: async () => ({}),
		history: async (ref) => held[ref] ?? []
	});

	const def = (source: string) => ({
		title: source,
		runner: 'test',
		spec: { path: 'gates/x.test.ts' },
		rule: '== 1',
		strength: 'tested',
		scope: 'global',
		source: { base64: Buffer.from(source).toString('base64') }
	});
	const ci = (name: string, input: object, commit: string, runId: string): any =>
		ops.runCiOp(name, input, {
			sha: commit,
			ref: 'refs/heads/main',
			pr: null,
			event: 'push',
			runId
		});
	const merge = async (pr: number, commit: string, input: object) => {
		const i = await run('intent.create', { title: `#${pr}` });
		await run('intent.update', { intent: i.id, pr_number: pr });
		const g = await run('gate.define', { ...input, intent: i.id });
		await ci('gate.apply', { pr }, commit, `apply-${pr}`);
		return g;
	};
	const planned = async (commit: string, runId: string) =>
		Object.fromEntries(
			(await ci('gate.plan', {}, commit, runId)).gates.map((g: any) => [g.gate_id, g.def_hash])
		);

	const v1 = await activeGate(admin, def('// v1'));
	const v2 = await merge(7, sha('b'), { ...def('// v2'), id: v1.id });
	const added = await merge(8, sha('c'), def('// new'));

	expect(await planned(sha('0'), 'r-old')).toEqual({ [v1.id]: v1.def_hash });
	expect(await planned(sha('b'), 'r-b')).toEqual({ [v1.id]: v2.def_hash });
	expect(await planned(sha('c'), 'r-c')).toEqual({
		[v1.id]: v2.def_hash,
		[added.id]: added.def_hash
	});
	const report = (def_hash: string) => ({ gate_id: v1.id, def_hash, value: 1 });
	expect((await ci('gate.report', report(v1.def_hash), sha('0'), 'r-old')).pass).toBe(true);

	// A merge replaces the version while run r-b is still measuring.
	await merge(9, sha('d'), { ...def('// v3'), id: v1.id });
	expect((await ci('gate.report', report(v2.def_hash), sha('b'), 'r-b')).pass).toBe(true);
	await expect(ci('gate.report', report(v2.def_hash), sha('c'), 'r-new')).rejects.toThrow(
		'stale_def'
	);
});
