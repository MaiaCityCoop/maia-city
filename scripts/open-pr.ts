// I-124: the open-pr workflow's entry point. Opens the agent's PR into main with the GitHub App's
// own short-lived token (GH_TOKEN, minted in that job), so avenMAIA is its author and no person
// is mailed for its merge. An open PR of the same branch is updated instead of opened twice, and
// a draft (one live opened for a cloud worker, I-215) is marked ready.
// No package imports: this job never runs `bun install`.
import { openPrOf, tools } from './gh';
import { checkBranch } from './pr';

type Gh = Pick<ReturnType<typeof tools>, 'sh' | 'must' | 'openPr'>;

/** Opens or updates the PR of `branch`; returns its number. */
export async function openFor(gh: Gh, o: { branch: string; title: string; body: string }) {
	checkBranch(o.branch);
	const open = openPrOf(gh.sh, o.branch);
	if (open) {
		gh.must(['gh', 'pr', 'edit', String(open), '--title', o.title, '--body', o.body]);
		// I-215: a cloud worker builds on the draft live opened for its intent; done, it is ready.
		const draft = gh.sh(['gh', 'pr', 'view', String(open), '--json', 'isDraft', '-q', '.isDraft']);
		if (draft.out === 'true') gh.must(['gh', 'pr', 'ready', String(open)]);
		return open;
	}
	return gh.openPr({ head: o.branch, base: 'main', title: o.title, body: o.body });
}

if (import.meta.main) {
	const env = (k: string) => process.env[k] ?? '';
	const pr = await openFor(tools(process.argv[2] ?? '.'), {
		branch: env('BRANCH'),
		title: env('TITLE'),
		body: env('BODY')
	});
	console.log(`https://github.com/${env('GITHUB_REPOSITORY')}/pull/${pr}`);
}
