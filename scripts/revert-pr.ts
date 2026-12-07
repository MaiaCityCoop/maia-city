// I-22: the revert job's entry point. Runs on main's checkout after the gates job blamed a
// commit, with the GitHub App's token (GH_TOKEN), so its PR triggers the required checks.
// No package imports: this job never runs `bun install`. I-90: it called a must() that did not
// exist, so it threw on every red main; the job is now a function a gate runs with a stand-in gh.
import { tools } from './gh';
import { openRevert, type Forge, type RevertResult } from './revert';

/** The parts of gh and git the revert job uses: the real ones, or a gate's stand-in. */
export type Gh = Pick<ReturnType<typeof tools>, 'must' | 'branchExists' | 'openPr'>;

/** The forge the revert opens its PR through. */
export const forgeOf = (gh: Gh): Forge => ({
	branchExists: gh.branchExists,
	push: async (b) => void gh.must(['git', 'push', 'origin', b]),
	openPr: (o) => gh.openPr({ ...o, head: o.branch }),
	autoMerge: async (pr) => void gh.must(['gh', 'pr', 'merge', String(pr), '--auto', '--squash'])
});

/** Reverts the commit the gates job blamed, as its GUILTY_* variables name it. */
export function revertFromEnv(dir: string, env: (k: string) => string, gh: Gh) {
	const pr = Number(env('GUILTY_PR'));
	return openRevert({
		dir,
		base: gh.must(['git', 'rev-parse', 'HEAD']),
		guilty: { sha: env('GUILTY_SHA'), subject: env('GUILTY_SUBJECT'), pr: pr || null },
		intent: env('GUILTY_INTENT') || null,
		gates: env('GUILTY_GATES').split(',').filter(Boolean),
		forge: forgeOf(gh)
	});
}

/** What the job prints for its result. */
export const reportOf = (r: RevertResult) =>
	'pr' in r ? `Opened revert PR #${r.pr} with auto-merge` : `::warning::No revert PR: ${r.skipped}`;

if (import.meta.main) {
	const dir = process.argv[2] ?? '.';
	const r = await revertFromEnv(dir, (k) => process.env[k] ?? '', tools(dir));
	console.log(reportOf(r));
}
