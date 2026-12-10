// I-60: the pipeline heals itself. Events get lost (2026-12-07: merges started no workflows), so a
// scheduled pass compares what should be true with what is and starts what is missing. reconcile()
// decides from the facts alone; run as a script, it gathers the facts with gh and each
// environment's /health and carries out the actions with the App token (GH_TOKEN). I-203: a revert
// of main that can never land (red on its own checks, or conflicting) is closed with a note.
// I-254: live runs the pass every 10 minutes (the pipeline actor, I-266) and the workflow is gone; this
// script stays as a manual tool: `GH_TOKEN=<token> bun scripts/reconcile.ts`. No package imports.
import { landPr, tools } from './gh';
import { API as HEALTH } from '../api/provenance';
import { REPOSITORY } from '../api/urls';
import { BRANCHES, HEALED_WORKFLOWS, requiredOn } from '../api/checks';
import {
	dropNote,
	reconcile,
	type Action,
	type Facts,
	type Run,
	type Workflow,
	WORKFLOW_FILE
} from '../api/reconcile';

// I-252: the planner lives in api/reconcile.ts, one copy for live's job and this script.
export { reconcile, STALL_MS, STUCK_MS, type Action, type Facts } from '../api/reconcile';

/** The gh arguments that close a stuck revert with a note and delete its branch (I-203). */
export function dropArgs(a: Extract<Action, { do: 'drop' }>, repo: string): string[] {
	return ['pr', 'close', String(a.pr), '--repo', repo, '--delete-branch', '--comment', dropNote(a)];
}

// --- The job: gather the facts, act on them ----------------------------------------------

const REPO = process.env.GITHUB_REPOSITORY ?? REPOSITORY;
const FILE = WORKFLOW_FILE;
const BY_NAME: Record<string, Workflow> = HEALED_WORKFLOWS;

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
		// an unreachable /health leaves the commit unknown (null), which the reconcile reports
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
