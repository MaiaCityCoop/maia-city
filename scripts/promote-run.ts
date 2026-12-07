// I-56: the promote job's entry point, on main's checkout with the App token, so the PR it opens
// and merges triggers the deploy and gate runs. FROM, TO and SHA come from the workflow event.
// No package imports: this job never runs `bun install`.
import { tools } from './gh';
import { landOpen, landPr, promote, promoteBranch, type Forge } from './promote';

const env = (k: string) => process.env[k] ?? '';
const DIR = process.argv[2] ?? '.';

const gh = tools(DIR);
const forge: Forge = {
	branchExists: gh.branchExists,
	pushBranch: async (b, sha) => void gh.must(['git', 'push', 'origin', `${sha}:refs/heads/${b}`]),
	openPr: gh.openPr,
	// I-81: auto-merge, or merge at once when the PR is already green.
	autoMerge: async (pr) => void (await landPr(gh.sh, pr))
};

const r = await promote({ dir: DIR, from: env('FROM'), to: env('TO'), sha: env('SHA'), forge });
if ('pr' in r)
	console.log(
		`Opened PR #${r.pr} to bring ${env('SHA').slice(0, 7)} to ${env('TO')}; it merges itself`
	);
else if (r.skipped === 'open') {
	// I-81: an earlier run opened it; land it now instead of leaving it open.
	const open = await landOpen(gh.sh, promoteBranch(env('TO'), env('SHA')));
	console.log(
		open
			? `Promotion PR #${open.pr} to ${env('TO')} was open: ${open.landed === 'merged' ? 'merged' : 'auto-merge on'}`
			: `::warning::A promotion branch to ${env('TO')} exists but no open PR: nothing to land`
	);
} else console.log(`::warning::No promotion to ${env('TO')}: ${r.skipped}`);
