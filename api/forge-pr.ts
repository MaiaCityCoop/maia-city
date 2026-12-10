// I-299: live opens an intent's PR itself, as the App, so no workflow runner is taken to mint a
// token and call one endpoint (the open-pr workflow did, 40 runs in four hours). An open PR of the
// branch is updated instead of opened twice, and a draft is marked ready unless a draft is asked for
// (a cloud worker's draft is done when its worker says so, I-215). Only the outbox calls it.
import { gh } from './forge-http';

/** One call to GitHub's API as the App: a REST path, or '/graphql' with a query body. */
export type PrCall = (method: string, path: string, body?: unknown) => Promise<unknown>;

/** What the outbox asks for: the branch's PR into main, with this title and body. */
export type PrWrite = { branch: string; title: string; body: string; draft: boolean };

const READY = `mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) {
	clientMutationId } }`;

/** Opens or updates the PR of the branch into main; returns its number. */
export async function openOrUpdatePr(call: PrCall, repo: string, o: PrWrite): Promise<number> {
	const owner = repo.split('/')[0];
	const open = (await call(
		'GET',
		`/repos/${repo}/pulls?head=${owner}:${encodeURIComponent(o.branch)}&state=open`
	)) as { number: number; draft: boolean; node_id: string }[];
	const pr = open[0];
	if (!pr) {
		const made = (await call('POST', `/repos/${repo}/pulls`, {
			head: o.branch,
			base: 'main',
			title: o.title,
			body: o.body,
			draft: o.draft
		})) as { number: number };
		return made.number;
	}
	await call('PATCH', `/repos/${repo}/pulls/${pr.number}`, { title: o.title, body: o.body });
	if (pr.draft && !o.draft) {
		const res = (await call('POST', '/graphql', {
			query: READY,
			variables: { id: pr.node_id }
		})) as { errors?: { message: string }[] };
		if (res.errors?.length)
			throw new Error(`github ready #${pr.number}: ${res.errors.map((e) => e.message).join('; ')}`);
	}
	return pr.number;
}

/** What the outbox does with a PR write where the forge cannot open PRs. */
export function noOpenPr(): never {
	throw new Error('no_open_pr');
}

/** The forge's openPr on GitHub, with the App's installation token. */
export function prMethods(repo: string, token: () => Promise<string>) {
	const call: PrCall = async (method, path, body) =>
		gh(path, await token(), {
			method,
			...(body === undefined ? {} : { body: JSON.stringify(body) })
		});
	return {
		openPr: (o: PrWrite) => openOrUpdatePr(call, repo, o)
	};
}
