// G (I-53) PR code never shares a job with the reporting token. The runner used to install and
// test the PR in the job that holds id-token: write, so PR code (an install script, a test) could
// mint the token and report anything. On a PR the runner now plans and reports in jobs that check
// out only main's runner, and measures in a job without id-token; the reporter re-reads the plan
// with its own token and reports only planned gates.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

type Step = {
	uses?: string;
	run?: string;
	with?: Record<string, string>;
	'working-directory'?: string;
};
type Job = {
	if?: string;
	needs?: string | string[];
	permissions?: Record<string, string>;
	steps?: Step[];
};
const wf = Bun.YAML.parse(readFileSync('.github/workflows/gate-runner.yml', 'utf8')) as {
	permissions?: Record<string, string>;
	jobs: Record<string, Job>;
};
const jobs = Object.entries(wf.jobs);
const tokenJobs = jobs.filter(([, j]) => j.permissions?.['id-token'] === 'write');
const pushOnly = (j: Job) => /github\.event_name == 'push'/.test(j.if ?? '');
const onPr = (j: Job) => /github\.event_name == 'pull_request'/.test(j.if ?? '');
/** Checks out anything but main's runner, or runs a command in it. */
const touchesCommit = (j: Job) =>
	(j.steps ?? []).some(
		(s) =>
			(s.uses?.startsWith('actions/checkout') &&
				!(s.with?.repository === 'MaiaCityCoop/maia.city' && s.with?.ref === 'main')) ||
			s['working-directory'] === 'ws' ||
			/\bws\b/.test(s.run ?? '')
	);
const runs = (j: Job, flag: string) => (j.steps ?? []).some((s) => (s.run ?? '').includes(flag));

test('no job inherits id-token from the workflow', () => {
	expect(wf.permissions?.['id-token']).toBeUndefined();
});

test("every job holding the token on a PR runs only main's runner", () => {
	for (const [name, j] of tokenJobs)
		if (!pushOnly(j)) expect({ name, touches: touchesCommit(j) }).toEqual({ name, touches: false });
});

test('a PR is measured without the token, then reported with it', () => {
	const measure = jobs.find(([, j]) => onPr(j) && runs(j, '--measure'));
	const report = jobs.find(([, j]) => onPr(j) && runs(j, '--report'));
	expect(measure).toBeDefined();
	expect(report).toBeDefined();
	expect(measure![1].permissions?.['id-token']).toBeUndefined();
	expect(measure![1].permissions).toBeDefined();
	expect(report![1].permissions?.['id-token']).toBe('write');
	expect([report![1].needs].flat()).toContain(measure![0]);
});

test('the reporter keeps only planned gates, one finite value each', async () => {
	const { acceptResults } = await import('../scripts/gate-results');
	const plan = [
		{ gate_id: 'g1', def_hash: 'h1' },
		{ gate_id: 'g2', def_hash: 'h2' }
	];
	const kept = acceptResults(plan, [
		{ gate_id: 'g1', def_hash: 'h1', value: 1, ms: 5, log: '', sandboxed: true },
		{ gate_id: 'g1', def_hash: 'h1', value: 0, ms: 5, log: '', sandboxed: true },
		{ gate_id: 'g2', def_hash: 'stale', value: 1, ms: 5, log: '', sandboxed: true },
		{ gate_id: 'g3', def_hash: 'h3', value: 1, ms: 5, log: '', sandboxed: true },
		{ gate_id: 'g2', def_hash: 'h2', value: Number.NaN, ms: 5, log: '', sandboxed: true }
	]);
	expect(kept.map((r) => [r.gate_id, r.value])).toEqual([['g1', 1]]);
});
