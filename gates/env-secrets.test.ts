// G (I-151) Keys whose value differs between next and live are environment secrets, read only
// where an environment decides them. POLAR_API_KEY and POSTMARK_MAIL_KEY are held by the GitHub
// environments next and live under one name each; scripts/env-secrets.ts finds every read of them
// outside a job that runs in an environment, at workflow level, or through a branch ternary. The
// repository's workflows have none; each kind of misplaced read is caught; the deploy job reads both
// in its own branch's environment. Every other secret stays a repo secret (Samuel, 2026-12-08).
import { expect, test } from 'bun:test';
import { misplacedReads, workflows } from '../scripts/env-secrets';

test("the repository's workflows read the per-environment keys only in environment jobs", () => {
	const all = workflows();
	expect(all.flatMap(({ file, flow }) => misplacedReads(file, flow))).toEqual([]);
	const deploy = all.find((w) => w.file === 'deploy.yml')!.flow as any; // eslint-disable-line @typescript-eslint/no-explicit-any
	expect(deploy.jobs.deploy.environment.name).toBe('${{ github.ref_name }}');
	expect(deploy.jobs.deploy.env.POLAR_API_KEY).toBe('${{ secrets.POLAR_API_KEY }}');
	expect(deploy.jobs.deploy.env.POSTMARK_SERVER_TOKEN).toBe('${{ secrets.POSTMARK_MAIL_KEY }}');
});

test('each kind of misplaced read is caught', () => {
	expect(
		misplacedReads('top.yml', { env: { POLAR_API_KEY: '${{ secrets.POLAR_API_KEY }}' } })
	).toEqual(['top.yml: workflow-level env reads POLAR_API_KEY']);
	expect(
		misplacedReads('job.yml', {
			jobs: { sync: { env: { K: '${{ secrets.POSTMARK_MAIL_KEY }}' } } }
		})
	).toEqual(['job.yml: job sync reads POSTMARK_MAIL_KEY outside an environment']);
	const ternary = "${{ github.ref_name == 'next' && secrets.POLAR_API_KEY || '' }}";
	expect(
		misplacedReads('ternary.yml', { jobs: { d: { environment: 'next', env: { K: ternary } } } })
	).toEqual([`ternary.yml: job d reads POLAR_API_KEY through an expression: ${ternary}`]);
	expect(
		misplacedReads('ok.yml', {
			jobs: { d: { environment: 'live', steps: [{ env: { K: '${{ secrets.POLAR_API_KEY }}' } }] } }
		})
	).toEqual([]);
});
