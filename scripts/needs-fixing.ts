// I-215, I-237: an intent's PR that needs its worker wakes it again, whoever opened the PR. This
// labels such a PR needs-fixing as avenMAIA, taking the label off first so it is added anew; the Maia
// cloud worker task fires on that label. Live decides which PRs those are: one it links to an intent
// (intent.pr_number) whose claim no session holds (cloud.prs, asked with this job's OIDC token); the
// branch name does not matter. With a PR number (a CI or gate run of that PR just failed) it labels
// that PR. Without one (every 15 minutes) it looks at every open PR live links and labels the ones
// that need it:
//   - a check of its head commit failed (CI, the gates, the judge's own check), except a judge red
//     only for the intent's open todos: that is the worker's own work in progress (I-225);
//   - it no longer merges into main (a conflict);
//   - its last review asked for changes;
//   - its worker went quiet: nothing pushed for an hour while it is still a draft or its judge
//     waits only on open todos (a fire that was skipped, a session that ended early).
// A PR that waits on a person (needs-person) is left alone, and so is one labeled within the hour.
// The sweep also asks live (cloud.pending) for intents delegated a while ago that still have no PR,
// a draft that never opened, and opens each.
// No package imports: this job never runs `bun install`.
import { CHECK } from '../api/checks';
import { draftFor, type Delegated } from './cloud-draft';
import { tools } from './gh';
import { call, oidcToken } from './live-call';
import { OpCallError } from './state-sync';

type Gh = Pick<ReturnType<typeof tools>, 'sh' | 'must'>;

export const LABEL = 'needs-fixing';
export const PERSON = 'needs-person';
export const QUIET_MS = 60 * 60_000;
const FAILED = ['failure', 'timed_out', 'cancelled', 'action_required'];

/** What the sweep knows of one PR. */
export type PrFacts = {
	number: number;
	draft: boolean;
	labels: string[];
	mergeable: string | null;
	pushedAt: string;
	labeledAt: string | null;
	checks: { name: string; conclusion: string | null; output?: { title?: string | null } }[];
	changesRequested: boolean;
	/** The intent live links to this PR and whether a session holds its claim; null: none. */
	intent: Linked | null;
};

/** What live says of one PR's intent (cloud.prs). */
type Linked = { name: string; held: boolean };

/** The judge's title when only the intent's open todos hold it (api/ops/ci.ts writes it). */
const OPEN_ONLY = /^0 failed, 0 not reported, [1-9]\d* open$/;

/** A judge red only because the intent's todos are open: every gate passed (I-225). */
const openWorkOnly = (c: PrFacts['checks'][number]) =>
	c.name === CHECK.judge.name && OPEN_ONLY.test(c.output?.title ?? '');

/** Why the PR needs its worker again, or null when it does not. */
export function needs(pr: PrFacts, now: number): string | null {
	if (!pr.intent || pr.intent.held || pr.labels.includes(PERSON)) return null;
	if (pr.labeledAt && now - Date.parse(pr.labeledAt) < QUIET_MS) return null;
	const red = pr.checks.filter((c) => FAILED.includes(c.conclusion ?? ''));
	const failed = red.find((c) => !openWorkOnly(c));
	if (failed) return `${failed.name} ${failed.conclusion}`;
	if (pr.mergeable === 'dirty') return 'it conflicts with main';
	if (pr.changesRequested) return 'a review asked for changes';
	const waits = pr.draft || red.length > 0;
	if (waits && now - Date.parse(pr.pushedAt) > QUIET_MS) return 'its worker went quiet';
	return null;
}

const json = <T>(gh: Gh, path: string): T => JSON.parse(gh.must(['gh', 'api', path])) as T;

/** Labels the PR needs-fixing anew, so the worker's trigger fires. */
export function label(gh: Gh, repo: string, pr: number) {
	gh.sh(['gh', 'api', '-X', 'DELETE', `repos/${repo}/issues/${pr}/labels/${LABEL}`]);
	gh.must([
		'gh',
		'api',
		'-X',
		'POST',
		`repos/${repo}/issues/${pr}/labels`,
		'-f',
		`labels[]=${LABEL}`
	]);
}

type Pull = {
	number: number;
	draft: boolean;
	head: { ref: string; sha: string };
	labels: { name: string }[];
	mergeable_state?: string;
};

/** The facts of one open PR, from GitHub's REST API. */
function factsOf(gh: Gh, repo: string, p: Pull, intent: Linked): PrFacts {
	const full = json<Pull>(gh, `repos/${repo}/pulls/${p.number}`);
	const commit = json<{ commit: { committer: { date: string } } }>(
		gh,
		`repos/${repo}/commits/${p.head.sha}`
	);
	const runs = json<{ check_runs: PrFacts['checks'] }>(
		gh,
		`repos/${repo}/commits/${p.head.sha}/check-runs?per_page=100`
	);
	const events = json<{ event: string; label?: { name: string }; created_at: string }[]>(
		gh,
		`repos/${repo}/issues/${p.number}/events?per_page=100`
	);
	const reviews = json<{ state: string }[]>(gh, `repos/${repo}/pulls/${p.number}/reviews`);
	const labeled = events.filter((e) => e.event === 'labeled' && e.label?.name === LABEL);
	return {
		number: p.number,
		draft: p.draft,
		labels: p.labels.map((l) => l.name),
		mergeable: full.mergeable_state ?? null,
		pushedAt: commit.commit.committer.date,
		labeledAt: labeled.at(-1)?.created_at ?? null,
		checks: runs.check_runs,
		changesRequested: reviews.at(-1)?.state === 'CHANGES_REQUESTED',
		intent
	};
}

/** Labels every open PR of an intent that needs its worker; returns what it labeled and why. */
export async function sweep(gh: Gh, repo: string, now = Date.now()): Promise<string[]> {
	const open = json<Pull[]>(gh, `repos/${repo}/pulls?state=open&per_page=100`);
	const links = await linksOf(open.map((o) => o.number));
	const done: string[] = [];
	for (const p of open) {
		const intent = links.get(p.number);
		// Only a PR live links to an intent nobody holds costs the requests its facts take.
		if (!intent || intent.held) continue;
		const why = needs(factsOf(gh, repo, p, intent), now);
		if (!why) continue;
		label(gh, repo, p.number);
		done.push(`#${p.number} (${intent.name}): ${why}`);
	}
	return done;
}

/**
 * True when live does not serve an op (cloud.pending, cloud.prs) to this workflow yet: before the
 * release that carries the op and this workflow's trust, live answers unknown_op or untrusted: workflow. Then the sweep
 * says so and goes on; any other answer is a real failure.
 */
export const notServedYet = (e: unknown) =>
	e instanceof OpCallError &&
	((e.status === 404 && e.code === 'unknown_op') ||
		(e.status === 401 && e.code === 'untrusted: workflow'));

type Pending = { id: string; name: string; title: string };

/** Asks live with this job's token; before the release that serves the op, says so and answers null. */
async function ask<T>(op: string, input: object): Promise<T | null> {
	try {
		return await call<T>(await oidcToken(), op, input);
	} catch (e) {
		if (!notServedYet(e)) throw e;
		console.log(
			`::warning::live does not serve ${op} to this workflow yet (${(e as OpCallError).code})`
		);
		return null;
	}
}

/** The intents live links to these PRs (at most a page of 100), by PR number (cloud.prs). */
async function linksOf(prs: number[]): Promise<Map<number, Linked>> {
	const got = prs.length
		? await ask<{ prs: ({ pr_number: number } & Linked)[] }>('cloud.prs', { prs })
		: null;
	return new Map((got?.prs ?? []).map((l) => [l.pr_number, { name: l.name, held: l.held }]));
}

/**
 * A live released before I-237 refuses a failed run's token (untrusted: event): the run says so and
 * leaves the PR to the next sweep instead of failing.
 */
function beforeRunTrust(e: unknown): Map<number, Linked> {
	if (!(e instanceof OpCallError && e.status === 401 && e.code === 'untrusted: event')) throw e;
	console.log('::warning::live does not trust a failed run yet; the next sweep looks at this PR');
	return new Map();
}

/** The delegations live says have no draft yet. */
async function pendingOf(): Promise<Pending[]> {
	return (await ask<{ intents: Pending[] }>('cloud.pending', {}))?.intents ?? [];
}

/** Opens the drafts live asked for that never opened; draftFor finds one already there. */
export async function openMissing(
	gh: ReturnType<typeof tools>,
	repo: string,
	pending: { id: string; name: string; title: string }[]
): Promise<string[]> {
	const done: string[] = [];
	for (const p of pending) {
		const d: Delegated = { intent: p.id, name: p.name, title: p.title };
		done.push(`${p.name}: draft #${await draftFor(gh, repo, d)} (it had none)`);
	}
	return done;
}

if (import.meta.main) {
	const gh = tools('.');
	const repo = process.env.GITHUB_REPOSITORY ?? 'MaiaCityCoop/maia.city';
	const pr = Number(process.env.PR ?? '');
	if (Number.isInteger(pr) && pr > 0) {
		const p = json<Pull>(gh, `repos/${repo}/pulls/${pr}`);
		const intent = (await linksOf([pr]).catch(beforeRunTrust)).get(pr);
		if (intent && !intent.held && !p.labels.some((l) => l.name === PERSON)) {
			label(gh, repo, pr);
			console.log(`#${pr} (${intent.name}): a run failed, labeled ${LABEL}`);
		}
	} else {
		for (const line of await sweep(gh, repo)) console.log(line);
		for (const line of await openMissing(gh, repo, await pendingOf())) console.log(line);
	}
}
