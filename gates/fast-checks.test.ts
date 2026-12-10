// I-96: PR checks stop waiting on one call per gate and on jobs that run one after another, and
// a promotion refused with 'unstable status' still lands.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { landPr } from '../scripts/promote';
import { activeGate } from '../test/helpers/active-gate';
import { b64, claims, gateDef } from '../test/helpers/fixtures';
import { actors, useLocal } from '../test/helpers/local';

const { ci: runCi } = useLocal('fast', { as: actors.agent });

const yaml = (p: string) => Bun.YAML.parse(readFileSync(p, 'utf8')) as any;

test('many sources and reports travel in one call each', async () => {
	const gate = (title: string) =>
		activeGate(
			actors.agent,
			gateDef('gates/x.test.ts', { title, scope: 'global', source: { base64: b64(title) } })
		);
	const gates = [await gate('one'), await gate('two')];
	const main = claims.main('a'.repeat(40), { runId: '1' });
	const ci = (name: string, input: object): any => runCi(name, input, main);

	const plan = await ci('gate.plan', {});
	const hashes = plan.gates.map((g: any) => g.source_hash);
	expect(Object.keys((await ci('gate.sources', { hashes })).sources).sort()).toEqual(hashes.sort());
	const report = (g: any) => ({ gate_id: g.id, def_hash: g.def_hash, value: 1 });
	const { results } = await ci('gate.reports', {
		reports: [report(gates[0]), { ...report(gates[1]), def_hash: 'f'.repeat(64) }]
	});
	expect(results[0].verdict.pass).toBe(true);
	expect(results[1].error).toContain('stale_def');

	const runner = readFileSync('scripts/gate-runner.ts', 'utf8');
	expect(runner).toContain("'gate.sources'");
	expect(runner).toContain("'gate.reports'");
});

test('measuring is split, e2e and the proofs run beside the lanes, and ci requires all', () => {
	const runner = yaml('.github/workflows/gate-runner.yml').jobs.measure;
	expect(runner.strategy.matrix.shard).toEqual([1, 2]);
	const { jobs } = yaml('.github/workflows/ci.yml');
	expect(jobs.e2e.needs).toBeUndefined();
	// I-209: the Lean proofs and their differential test run in their own job, beside the lanes.
	expect(jobs.proofs.needs).toBeUndefined();
	expect(jobs.ci.needs).toEqual(['lanes', 'e2e', 'proofs']);
	expect(jobs.ci.if).toBe('always()');
	expect(jobs.ci.steps[0].run).toContain('success');
});

test("a promotion refused with 'unstable status' is merged, waiting if it must", async () => {
	let merges = 0;
	const sh = (cmd: string[]) => {
		if (cmd.includes('--auto'))
			return {
				code: 1,
				out: '',
				err: 'Pull request is in unstable status (enablePullRequestAutoMerge)'
			};
		merges++;
		return { code: merges < 3 ? 1 : 0, out: '', err: 'Required status check is expected.' };
	};
	expect(await landPr(sh, 204, { sleep: async () => {} })).toBe('merged');
	expect(merges).toBe(3);
});
