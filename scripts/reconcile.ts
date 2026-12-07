// I-60: the pipeline heals itself. Events get lost (2026-12-07: merges started no workflows), so a
// scheduled pass compares what should be true with what is and starts what is missing. reconcile()
// decides from the facts alone; run as a script, it gathers the facts with gh and each
// environment's /health and carries out the actions with the App token (GH_TOKEN).
// No package imports: the job never runs `bun install`.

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
	/** base: the branch a PR goes into; only PRs into main run CI and the gates (I-68). */
	prs: { number: number; sha: string; at: number; base?: string }[];
	runs: Run[];
	served: { env: 'next' | 'live'; commit: string | null }[];
};
export type Action =
	| { do: 'dispatch'; workflow: Workflow; ref: string }
	| { do: 'reopen'; pr: number }
	| { do: 'rerun'; run: number }
	| { do: 'cancel'; run: number };

/** Runs that ended without a verdict; a real failure is left alone, or re-runs would loop. */
const DROPPED = new Set(['cancelled', 'timed_out', 'startup_failure']);
/** What each branch must have run on its head. */
const NEEDS: Record<string, Workflow[]> = {
	main: ['ci', 'gates'],
	next: ['gates'],
	live: ['gates']
};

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

export function reconcile(f: Facts, opts: { graceMs: number; hungMs: number }): Action[] {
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
	// I-68: promotions into next and live run no workflow; the judge posts their check.
	for (const pr of f.prs.filter((p) => settled(p.at) && (p.base ?? 'main') === 'main')) {
		const runs = (['ci', 'gates'] as const).map((w) => latest(f.runs, w, pr.sha));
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
const HEALTH: Record<'next' | 'live', string> = {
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

async function facts(): Promise<Facts> {
	const branches = (['main', 'next', 'live'] as const).map((name) => {
		const c = json<{ sha: string; commit: { committer: { date: string } } }>([
			'api',
			`repos/${REPO}/commits/${name}`
		]);
		return { name, sha: c.sha, at: time(c.commit.committer.date) };
	});
	const prs = json<
		{ number: number; headRefOid: string; updatedAt: string; baseRefName: string }[]
	>([
		'pr',
		'list',
		'--repo',
		REPO,
		'--state',
		'open',
		'--json',
		'number,headRefOid,updatedAt,baseRefName'
	]).map((p) => ({
		number: p.number,
		sha: p.headRefOid,
		at: time(p.updatedAt),
		base: p.baseRefName
	}));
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
function act(a: Action) {
	if (a.do === 'dispatch')
		return gh(['workflow', 'run', FILE[a.workflow], '--repo', REPO, '--ref', a.ref]);
	if (a.do === 'rerun') return gh(['run', 'rerun', String(a.run), '--repo', REPO]);
	if (a.do === 'cancel') return gh(['run', 'cancel', String(a.run), '--repo', REPO]);
	gh(['pr', 'close', String(a.pr), '--repo', REPO]);
	return gh(['pr', 'reopen', String(a.pr), '--repo', REPO]);
}

if (import.meta.main) {
	const actions = reconcile(await facts(), { graceMs: 10 * 60_000, hungMs: 45 * 60_000 });
	if (!actions.length) console.log('All current: nothing to do.');
	for (const a of actions) {
		console.log(JSON.stringify(a));
		try {
			act(a);
		} catch (e) {
			console.log(`::warning::${e instanceof Error ? e.message : String(e)}`);
		}
	}
}
