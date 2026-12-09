// I-60: the pipeline heals itself. Events get lost (2026-12-07: merges started no workflows), so a
// scheduled pass compares what should be true with what is and starts what is missing. reconcile()
// decides from the facts alone; run as a script, it gathers the facts with gh and each
// environment's /health and carries out the actions with the App token (GH_TOKEN). I-203: a revert
// of main that can never land (red on its own checks, or conflicting) is closed with a note.
// No package imports: the job never runs `bun install`.
import { landPr, MERGEABLE_NOW, tools } from './gh';
import { BRANCHES, requiredOn } from '../api/checks';

type Workflow = 'ci' | 'gates' | 'deploy';
type Run = {
	id: number;
	workflow: Workflow;
	sha: string;
	status: 'completed' | 'in_progress' | 'queued' | 'waiting' | 'requested' | 'pending';
	conclusion: string | null;
	created: number;
};
export type Facts = {
	now: number;
	branches: { name: 'main' | 'next' | 'live'; sha: string; at: number }[];
	/**
	 * base: the branch a PR goes into; only PRs into main run CI and the gates (I-68). head, state
	 * (GitHub's mergeStateStatus) and opened let the watchdog land a stuck promotion (I-163).
	 */
	prs: {
		number: number;
		sha: string;
		at: number;
		base?: string;
		head?: string;
		state?: string;
		opened?: number;
		/** I-213: the checks that passed on the head, by name. */
		passed?: string[];
	}[];
	runs: Run[];
	served: { env: 'next' | 'live'; commit: string | null }[];
};
export type Action =
	| { do: 'dispatch'; workflow: Workflow; ref: string }
	| { do: 'reopen'; pr: number }
	| { do: 'rerun'; run: number }
	| { do: 'cancel'; run: number }
	| { do: 'land'; pr: number }
	| { do: 'drop'; pr: number; branch: string; why: 'red' | 'conflict' }
	| { do: 'alarm'; pr: number; base: string; minutes: number; missing: string[] };

/** Runs that ended without a verdict; a real failure is left alone, or re-runs would loop. */
const DROPPED = new Set(['cancelled', 'timed_out', 'startup_failure']);
/** What each branch must have run on its head. */
const NEEDS: Record<string, Workflow[]> = {
	main: ['ci', 'gates'],
	next: ['gates'],
	live: ['gates']
};

/** I-163: a promotion PR that can merge now but is still open after this long is landed. */
export const STUCK_MS = 2 * 60_000;
/** I-213: a promotion that cannot merge after this long is an alarm naming what it waits on. */
export const STALL_MS = 10 * 60_000;

/** The newest run of a workflow for a commit, or undefined. */
const latest = (runs: Run[], workflow: Workflow, sha: string) =>
	runs
		.filter((r) => r.workflow === workflow && r.sha === sha)
		.sort((a, b) => b.created - a.created)[0];

/** What to do about the newest run of one workflow on one head: nothing, re-run or cancel. */
function heal(run: Run, now: number, hungMs: number): Action | null {
	if (run.status !== 'completed')
		return now - run.created > hungMs ? { do: 'cancel', run: run.id } : null;
	return DROPPED.has(run.conclusion ?? '') ? { do: 'rerun', run: run.id } : null;
}

/**
 * I-203: why an open revert of main can never land, if it cannot: its own ci or gates really
 * failed, or it conflicts with main. Its intent is already back in working (I-21), so the revert is
 * closed and the fix goes back there. A run still going or dropped decides nothing.
 */
function revertStuck(
	pr: Facts['prs'][number],
	runs: (Run | undefined)[]
): 'red' | 'conflict' | null {
	if (!(pr.head ?? '').startsWith('revert/')) return null;
	if (pr.state === 'DIRTY') return 'conflict';
	return runs.some((r) => r?.status === 'completed' && r.conclusion === 'failure') ? 'red' : null;
}

/** The gh arguments that close a stuck revert with a note and delete its branch (I-203). */
export function dropArgs(a: Extract<Action, { do: 'drop' }>, repo: string): string[] {
	const intent = /^revert\/(I-\d+)$/.exec(a.branch)?.[1];
	const note = [
		a.why === 'red'
			? 'This revert cannot land: its own checks failed.'
			: 'This revert cannot land: it conflicts with main.',
		intent
			? `${intent} is back in working; fix it there and ship it again.`
			: 'The change it reverts needs a person to fix it on main.',
		'Closed by the reconcile pass; its branch is deleted so the next red main can open a fresh revert (I-203).'
	].join('\n\n');
	return ['pr', 'close', String(a.pr), '--repo', repo, '--delete-branch', '--comment', note];
}

export function reconcile(
	f: Facts,
	opts: { graceMs: number; hungMs: number; required?: Record<string, string[]> }
): Action[] {
	const settled = (at: number) => f.now - at >= opts.graceMs;
	const actions: Action[] = [];
	for (const b of f.branches.filter((b) => settled(b.at))) {
		for (const w of NEEDS[b.name]) {
			const r = latest(f.runs, w, b.sha);
			const a = r
				? heal(r, f.now, opts.hungMs)
				: { do: 'dispatch' as const, workflow: w, ref: b.name };
			if (a) actions.push(a);
		}
		const served = f.served.find((s) => s.env === b.name);
		if (served && served.commit !== b.sha)
			actions.push({ do: 'dispatch', workflow: 'deploy', ref: b.name });
	}
	// I-163: a promotion that is green and mergeable but still open missed its auto-merge.
	for (const pr of f.prs) {
		const promotion = pr.base !== 'main' && (pr.head ?? '').startsWith('promote/');
		const stuck = f.now - (pr.opened ?? pr.at) > STUCK_MS;
		if (promotion && stuck && MERGEABLE_NOW.has(pr.state ?? ''))
			actions.push({ do: 'land', pr: pr.number });
		// I-213: one that cannot merge says which required check its head lacks, instead of waiting.
		const age = f.now - (pr.opened ?? pr.at);
		if (promotion && age > STALL_MS && !MERGEABLE_NOW.has(pr.state ?? '')) {
			const need = opts.required?.[pr.base ?? ''] ?? [];
			const missing = need.filter((c) => !(pr.passed ?? []).includes(c));
			const minutes = Math.round(age / 60_000);
			actions.push({ do: 'alarm', pr: pr.number, base: pr.base ?? '', minutes, missing });
		}
	}
	// I-68: promotions into next and live run no workflow; the judge posts their check.
	for (const pr of f.prs.filter((p) => settled(p.at) && (p.base ?? 'main') === 'main')) {
		const runs = (['ci', 'gates'] as const).map((w) => latest(f.runs, w, pr.sha));
		const why = revertStuck(pr, runs);
		if (why) {
			actions.push({ do: 'drop', pr: pr.number, branch: pr.head!, why });
			continue;
		}
		if (runs.every((r) => !r)) {
			actions.push({ do: 'reopen', pr: pr.number });
			continue;
		}
		for (const r of runs) {
			const a = r && heal(r, f.now, opts.hungMs);
			if (a) actions.push(a);
		}
	}
	return actions;
}

// --- The job: gather the facts, act on them ----------------------------------------------

const REPO = process.env.GITHUB_REPOSITORY ?? 'MaiaCityCoop/maia.city';
export const HEALTH: Record<'next' | 'live', string> = {
	next: 'https://br-wild-fog-bhxug8xx-api.compute.c-10.eu-central-1.aws.neon.tech',
	live: 'https://br-silent-hall-bh3dqkli-api.compute.c-10.eu-central-1.aws.neon.tech'
};
const FILE: Record<Workflow, string> = { ci: 'ci.yml', gates: 'gates.yml', deploy: 'deploy.yml' };
const BY_NAME: Record<string, Workflow> = { CI: 'ci', Gates: 'gates', Deploy: 'deploy' };

function gh(args: string[]) {
	const p = Bun.spawnSync(['gh', ...args]);
	if (p.exitCode !== 0)
		throw new Error(`gh ${args.slice(0, 2).join(' ')}: ${p.stderr.toString().trim()}`);
	return p.stdout.toString().trim();
}
const json = <T>(args: string[]) => JSON.parse(gh(args)) as T;
const time = (s: string) => new Date(s).getTime();

async function served(env: 'next' | 'live') {
	const commit = await fetch(`${HEALTH[env]}/health`, { signal: AbortSignal.timeout(10_000) })
		.then((r) => r.json() as Promise<{ commit?: string | null }>)
		.then((h) => h.commit ?? null)
		.catch(() => null);
	return { env, commit };
}

/** The open PRs, with their merge state and the checks that passed on each head. */
function openPrs(): Facts['prs'] {
	return json<
		{
			number: number;
			headRefOid: string;
			updatedAt: string;
			createdAt: string;
			baseRefName: string;
			headRefName: string;
			mergeStateStatus: string;
			statusCheckRollup?: {
				name?: string;
				context?: string;
				conclusion?: string;
				state?: string;
			}[];
		}[]
	>([
		'pr',
		'list',
		'--repo',
		REPO,
		'--state',
		'open',
		'--json',
		'number,headRefOid,updatedAt,createdAt,baseRefName,headRefName,mergeStateStatus,statusCheckRollup'
	]).map((p) => ({
		number: p.number,
		sha: p.headRefOid,
		at: time(p.updatedAt),
		base: p.baseRefName,
		head: p.headRefName,
		state: p.mergeStateStatus,
		opened: time(p.createdAt),
		passed: (p.statusCheckRollup ?? [])
			.filter((c) => (c.conclusion ?? c.state) === 'SUCCESS')
			.map((c) => c.name ?? c.context ?? '')
	}));
}

async function facts(): Promise<Facts> {
	const branches = (['main', 'next', 'live'] as const).map((name) => {
		const c = json<{ sha: string; commit: { committer: { date: string } } }>([
			'api',
			`repos/${REPO}/commits/${name}`
		]);
		return { name, sha: c.sha, at: time(c.commit.committer.date) };
	});
	const prs = openPrs();
	const runs = json<
		{
			databaseId: number;
			workflowName: string;
			headSha: string;
			status: Run['status'];
			conclusion: string;
			createdAt: string;
		}[]
	>([
		'run',
		'list',
		'--repo',
		REPO,
		'--limit',
		'200',
		'--json',
		'databaseId,workflowName,headSha,status,conclusion,createdAt'
	])
		.filter((r) => BY_NAME[r.workflowName])
		.map((r) => ({
			id: r.databaseId,
			workflow: BY_NAME[r.workflowName],
			sha: r.headSha,
			status: r.status,
			conclusion: r.conclusion || null,
			created: time(r.createdAt)
		}));
	return {
		now: Date.now(),
		branches,
		prs,
		runs,
		served: await Promise.all([served('next'), served('live')])
	};
}

/** Carries out one action; reopening is the only way to fire pull_request again. */
async function act(a: Action) {
	if (a.do === 'alarm') {
		const why = a.missing.length
			? `its head lacks ${a.missing.join(', ')}`
			: 'GitHub refuses it with every required check present (a review, a conflict?)';
		throw new Error(`promotion PR #${a.pr} into ${a.base} is blocked ${a.minutes} min: ${why}`);
	}
	if (a.do === 'land') {
		const landed = await landPr(tools('.').sh, a.pr);
		// I-163: the record of a promotion the watchdog had to land.
		return console.log(`::notice::promotion PR #${a.pr} was green but open: ${landed}`);
	}
	if (a.do === 'drop') return gh(dropArgs(a, REPO));
	if (a.do === 'dispatch')
		return gh(['workflow', 'run', FILE[a.workflow], '--repo', REPO, '--ref', a.ref]);
	if (a.do === 'rerun') return gh(['run', 'rerun', String(a.run), '--repo', REPO]);
	if (a.do === 'cancel') return gh(['run', 'cancel', String(a.run), '--repo', REPO]);
	gh(['pr', 'close', String(a.pr), '--repo', REPO]);
	return gh(['pr', 'reopen', String(a.pr), '--repo', REPO]);
}

if (import.meta.main) {
	const required = Object.fromEntries(BRANCHES.map((b) => [b, requiredOn(b).map((c) => c.name)]));
	const actions = reconcile(await facts(), { graceMs: 10 * 60_000, hungMs: 45 * 60_000, required });
	if (!actions.length) console.log('All current: nothing to do.');
	for (const a of actions) {
		console.log(JSON.stringify(a));
		try {
			await act(a);
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			console.log(`::${a.do === 'alarm' ? 'error' : 'warning'}::${msg}`);
		}
	}
	// I-220: every open PR's state read again on live, in case a GitHub delivery was lost.
	const prs = await fetch(`${HEALTH.live}/jobs/pr-facts`, {
		method: 'POST',
		signal: AbortSignal.timeout(30_000)
	})
		.then((r) => r.text())
		.catch((e: Error) => `unreachable: ${e.message}`);
	console.log(`PR state refreshed on live: ${prs}`);
	// I-213: a stalled release turns this run red, where it is seen.
	if (actions.some((a) => a.do === 'alarm')) process.exit(1);
}
