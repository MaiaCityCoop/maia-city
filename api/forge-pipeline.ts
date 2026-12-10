// I-252: the healing pass's GitHub side. pipelineFacts reads what the pass decides from (branch
// heads, open PRs with merge state and passed checks, the last 200 workflow runs); heal carries out
// one action as the App. I-255: it also reads the rulesets and attestations live checks itself. Live sends every heal through the outbox (api/ops/forge-outbox.ts).
import { HEALED_WORKFLOWS } from './checks';
import type { Forge, RunTime } from './forge';
import { API, gh, ghWrite } from './forge-http';
import { StatementSchema, type Statement } from './provenance';
import { dropNote, type Action, type Run, WORKFLOW_FILE } from './reconcile';
import type { Ruleset } from './rulesets';
import { egress } from './services';

type Context =
	| { name: string; status?: string; conclusion: string | null }
	| { context: string; state: string };

/** I-252: the open PRs as the healing pass reads them (one GraphQL call). */
const OPEN_PRS = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) {
	pullRequests(states: OPEN, first: 100) { nodes { number headRefOid updatedAt createdAt baseRefName
	headRefName mergeStateStatus commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100)
	{ nodes { ... on CheckRun { name conclusion } ... on StatusContext { context state } } } } } } } } } } }`;

type OpenPr = {
	number: number;
	headRefOid: string;
	updatedAt: string;
	createdAt: string;
	baseRefName: string;
	headRefName: string;
	mergeStateStatus: string;
	commits: {
		nodes: { commit: { statusCheckRollup: { contexts: { nodes: Context[] } } | null } }[];
	};
};

const passedChecks = (p: OpenPr) =>
	(p.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? [])
		.filter((c) => ('context' in c ? c.state : c.conclusion) === 'SUCCESS')
		.map((c) => ('context' in c ? c.context : c.name));

const BY_NAME: Record<string, Run['workflow']> = HEALED_WORKFLOWS;

type ApiRun = {
	id: number;
	name: string;
	head_sha: string;
	status: Run['status'];
	conclusion: string | null;
	created_at: string;
};

/** The facts the healing pass reads: branch heads, open PRs and the last 200 workflow runs. */
async function readFacts(repo: string, token: string) {
	const branches = await Promise.all(
		(['main', 'next', 'live'] as const).map(async (name) => {
			const c = await gh<{ sha: string; commit: { committer: { date: string } } }>(
				`/repos/${repo}/commits/${name}`,
				token
			);
			return { name, sha: c.sha, at: Date.parse(c.commit.committer.date) };
		})
	);
	const [owner, name] = repo.split('/');
	const open = await gh<{ data?: { repository: { pullRequests: { nodes: OpenPr[] } } } }>(
		'/graphql',
		token,
		{ method: 'POST', body: JSON.stringify({ query: OPEN_PRS, variables: { owner, name } }) }
	);
	const prs = (open.data?.repository.pullRequests.nodes ?? []).map((p) => ({
		number: p.number,
		sha: p.headRefOid,
		at: Date.parse(p.updatedAt),
		base: p.baseRefName,
		head: p.headRefName,
		state: p.mergeStateStatus,
		opened: Date.parse(p.createdAt),
		passed: passedChecks(p)
	}));
	const pages = await Promise.all(
		[1, 2].map((page) =>
			gh<{ workflow_runs: ApiRun[] }>(
				`/repos/${repo}/actions/runs?per_page=100&page=${page}`,
				token
			)
		)
	);
	const runs = pages
		.flatMap((p) => p.workflow_runs)
		.filter((r) => BY_NAME[r.name])
		.map((r) => ({
			id: r.id,
			workflow: BY_NAME[r.name]!,
			sha: r.head_sha,
			status: r.status,
			conclusion: r.conclusion,
			created: Date.parse(r.created_at)
		}));
	return { branches, prs, runs };
}

/** Carries out one healing action as the App. */
async function healOne(repo: string, token: string, a: Exclude<Action, { do: 'alarm' }>) {
	const r = `/repos/${repo}`;
	if (a.do === 'dispatch')
		return ghWrite(
			`${r}/actions/workflows/${WORKFLOW_FILE[a.workflow]}/dispatches`,
			token,
			'POST',
			{
				ref: a.ref
			}
		);
	if (a.do === 'rerun') return ghWrite(`${r}/actions/runs/${a.run}/rerun`, token, 'POST');
	if (a.do === 'cancel') return ghWrite(`${r}/actions/runs/${a.run}/cancel`, token, 'POST');
	if (a.do === 'reopen') {
		// Reopening is the only way to fire pull_request again.
		await ghWrite(`${r}/pulls/${a.pr}`, token, 'PATCH', { state: 'closed' });
		return ghWrite(`${r}/pulls/${a.pr}`, token, 'PATCH', { state: 'open' });
	}
	if (a.do === 'land') {
		// I-163: a green promotion that missed its auto-merge lands as a merge commit.
		const p = await gh<{ head: { ref: string } }>(`${r}/pulls/${a.pr}`, token);
		await ghWrite(`${r}/pulls/${a.pr}/merge`, token, 'PUT', { merge_method: 'merge' });
		return ghWrite(`${r}/git/refs/heads/${p.head.ref}`, token, 'DELETE');
	}
	// I-203: a revert that can never land is closed with a note and its branch deleted.
	await ghWrite(`${r}/issues/${a.pr}/comments`, token, 'POST', { body: dropNote(a) });
	await ghWrite(`${r}/pulls/${a.pr}`, token, 'PATCH', { state: 'closed' });
	return ghWrite(`${r}/git/refs/heads/${a.branch}`, token, 'DELETE');
}

/** I-274: the most pages of 100 runs harness.metrics reads for one window. */
const RUN_PAGES = 10;

/** I-274: every workflow run created since then, with when it started and ended; read-only. */
async function readRunTimes(repo: string, token: string, since: number): Promise<RunTime[]> {
	const day = new Date(since).toISOString().slice(0, 10);
	const out: RunTime[] = [];
	for (let page = 1; page <= RUN_PAGES; page++) {
		const { workflow_runs } = await gh<{
			workflow_runs: { id: number; status: string; run_started_at: string; updated_at: string }[];
		}>(`/repos/${repo}/actions/runs?created=%3E%3D${day}&per_page=100&page=${page}`, token);
		for (const r of workflow_runs)
			out.push({
				id: r.id,
				started: Date.parse(r.run_started_at),
				ended: r.status === 'completed' ? Date.parse(r.updated_at) : null
			});
		if (workflow_runs.length < 100) break;
	}
	return out.filter((r) => r.started >= since);
}

/** I-255: GitHub's rulesets on the repository, each read whole (the list leaves out the rules). */
async function readRulesets(repo: string, token: string): Promise<Ruleset[]> {
	const ids = await gh<{ id: number }[]>(`/repos/${repo}/rulesets`, token);
	return Promise.all(ids.map((r) => gh<Ruleset>(`/repos/${repo}/rulesets/${r.id}`, token)));
}

/** I-255: the statements GitHub holds for a digest, decoded from their DSSE envelopes. */
async function readAttestations(repo: string, token: string, digest: string) {
	const res = await egress('github', `${API}/repos/${repo}/attestations/sha256:${digest}`, {
		headers: {
			accept: 'application/vnd.github+json',
			authorization: `Bearer ${token}`,
			'x-github-api-version': '2022-11-28'
		}
	});
	// GitHub answers 404 when it holds none: no attestation, which verify names.
	if (res.status === 404) return [];
	if (!res.ok) throw new Error(`github attestations: ${res.status}`);
	const body = (await res.json()) as {
		attestations: { bundle: { dsseEnvelope: { payload: string } } }[];
	};
	// A payload that is not a statement this reads attests nothing; verify names what is missing.
	return body.attestations.flatMap((a) => {
		const decoded = Buffer.from(a.bundle.dsseEnvelope.payload, 'base64').toString();
		const parsed = StatementSchema.safeParse(JSON.parse(decoded));
		return parsed.success ? [parsed.data] : [];
	});
}

/** The forge's healing methods, for the repository, with the App's installation token. */
export function pipelineMethods(
	repo: string,
	installationToken: () => Promise<string>
): Pick<Required<Forge>, 'pipelineFacts' | 'heal' | 'rulesets' | 'attestations' | 'runTimes'> {
	return {
		pipelineFacts: async () => readFacts(repo, await installationToken()),
		heal: async (a) => healOne(repo, await installationToken(), a),
		rulesets: async () => readRulesets(repo, await installationToken()),
		attestations: async (digest) => readAttestations(repo, await installationToken(), digest),
		runTimes: async (since) => readRunTimes(repo, await installationToken(), since)
	};
}
