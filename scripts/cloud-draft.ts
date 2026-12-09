// I-215: live's state starts a cloud worker. A new delegation to Claude makes live send the
// 'intent-delegated' dispatch through the App (forge.dispatch); the cloud-draft workflow runs this
// with the App's short-lived token: a branch avenMAIA/i-<n> off main with one empty commit, and a
// draft PR from it named for the intent. The Maia cloud worker task fires on that draft (its GitHub
// trigger), claims the intent and builds it on that branch; scripts/pr.ts marks it ready when done.
// No package imports: this job never runs `bun install`.
import { openPrOf, tools } from './gh';

type Gh = Pick<ReturnType<typeof tools>, 'sh' | 'must' | 'openPr'>;

/** The intent the dispatch names. */
export type Delegated = { intent: string; name: string; title: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The dispatch's intent, checked: a uuid, an I-<n> name and a one-line title. */
export function delegated(env: Record<string, string | undefined>): Delegated {
	const intent = (env.INTENT ?? '').trim();
	const name = (env.NAME ?? '').trim().toUpperCase();
	const title = (env.TITLE ?? '').trim();
	if (!UUID.test(intent)) throw new Error('INTENT is not an intent id');
	if (!/^I-\d{1,6}$/.test(name)) throw new Error('NAME is not an intent name (I-<n>)');
	if (!title || title.length > 200 || /[\r\n]/.test(title))
		throw new Error('TITLE is not a one-line title');
	return { intent, name, title };
}

/** The branch a cloud worker builds an intent on. */
export const branchOf = (name: string) => `avenMAIA/${name.toLowerCase()}`;

/** Opens the intent's draft PR, or finds the one already open; returns its number. */
export async function draftFor(gh: Gh, repo: string, d: Delegated): Promise<number> {
	const branch = branchOf(d.name);
	const open = openPrOf(gh.sh, branch);
	if (open) return open;
	if (gh.sh(['gh', 'api', `repos/${repo}/git/ref/heads/${branch}`]).code !== 0) {
		const main = gh.must(['gh', 'api', `repos/${repo}/git/ref/heads/main`, '-q', '.object.sha']);
		const tree = gh.must(['gh', 'api', `repos/${repo}/git/commits/${main}`, '-q', '.tree.sha']);
		const start = gh.must([
			'gh',
			'api',
			'-X',
			'POST',
			`repos/${repo}/git/commits`,
			'-f',
			`message=Start ${d.name}: ${d.title}`,
			'-f',
			`tree=${tree}`,
			'-f',
			`parents[]=${main}`,
			'-q',
			'.sha'
		]);
		gh.must([
			'gh',
			'api',
			'-X',
			'POST',
			`repos/${repo}/git/refs`,
			'-f',
			`ref=refs/heads/${branch}`,
			'-f',
			`sha=${start}`
		]);
	}
	return gh.openPr({
		head: branch,
		base: 'main',
		title: `${d.title} (${d.name})`,
		body: `Intent: ${d.name} (${d.intent}).\n\nOpened by live when the intent was delegated to Claude (I-215). The Maia cloud worker claims the intent and builds it on this branch, then marks this PR ready.`,
		draft: true
	});
}

if (import.meta.main) {
	const repo = process.env.GITHUB_REPOSITORY ?? 'MaiaCityCoop/maia.city';
	const pr = await draftFor(tools(process.argv[2] ?? '.'), repo, delegated(process.env));
	console.log(`https://github.com/${repo}/pull/${pr}`);
}
