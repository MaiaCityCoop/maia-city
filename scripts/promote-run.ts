// I-56: the promote job's entry point, on main's checkout with the App token, so the PR it opens
// and merges triggers the deploy and gate runs. FROM, TO and SHA come from the workflow event.
// No package imports: this job never runs `bun install`.
import { tools } from './gh';
import { promote, type Forge } from './promote';

const env = (k: string) => process.env[k] ?? '';
const DIR = process.argv[2] ?? '.';

const gh = tools(DIR);
const forge: Forge = {
	branchExists: gh.branchExists,
	pushBranch: async (b, sha) => void gh.must(['git', 'push', 'origin', `${sha}:refs/heads/${b}`]),
	openPr: gh.openPr,
	autoMerge: async (pr, method) =>
		void gh.must(['gh', 'pr', 'merge', String(pr), '--auto', `--${method}`, '--delete-branch'])
};

const r = await promote({ dir: DIR, from: env('FROM'), to: env('TO'), sha: env('SHA'), forge });
if ('pr' in r)
	console.log(
		`Opened PR #${r.pr} to bring ${env('SHA').slice(0, 7)} to ${env('TO')}; it merges itself`
	);
else console.log(`::warning::No promotion to ${env('TO')}: ${r.skipped}`);
