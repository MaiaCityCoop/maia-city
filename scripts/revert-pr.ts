// I-22: the revert job's entry point. Runs on main's checkout after the gates job blamed a
// commit, with the GitHub App's token (GH_TOKEN), so its PR triggers the required checks.
// No package imports: this job never runs `bun install`.
import { tools } from './gh';
import { openRevert, type Forge } from './revert';

const DIR = process.argv[2] ?? '.';
const env = (k: string) => process.env[k] ?? '';

const gh = tools(DIR);
const forge: Forge = {
	branchExists: gh.branchExists,
	push: async (b) => void gh.must(['git', 'push', 'origin', b]),
	openPr: (o) => gh.openPr({ ...o, head: o.branch }),
	autoMerge: async (pr) => void gh.must(['gh', 'pr', 'merge', String(pr), '--auto', '--squash'])
};

const pr = Number(env('GUILTY_PR'));
const r = await openRevert({
	dir: DIR,
	base: must(['git', 'rev-parse', 'HEAD']),
	guilty: { sha: env('GUILTY_SHA'), subject: env('GUILTY_SUBJECT'), pr: pr || null },
	intent: env('GUILTY_INTENT') || null,
	gates: env('GUILTY_GATES').split(',').filter(Boolean),
	forge
});
if ('pr' in r) console.log(`Opened revert PR #${r.pr} with auto-merge`);
else console.log(`::warning::No revert PR: ${r.skipped}`);
