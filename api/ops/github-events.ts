// I-220: GitHub tells us when a PR changes, instead of every open board asking it every 30 s.
// A signed webhook (api/routes/github.ts) names the PRs an event touches; their facts (conflict,
// review, queue, checks) are read once and stored in pr_facts, which the board follows as a live
// query, so a check turning green shows in seconds. An event that can move a promotion wakes the
// reconcile pass at once. The reconcile pass also refreshes every open PR each run, in case a
// delivery is lost: the schedules stay, as the fallback.
import { createHmac, timingSafeEqual } from 'node:crypto';
import * as z from 'zod';
import { HEALED_WORKFLOWS } from '../checks';
import { config } from '../config';
import { getForge } from '../forge';
import { log } from '../log';
import { send } from './forge-outbox';
import { linkPrByTitle } from './intents';
import { defineOp, type OpContext } from './registry';

/** GitHub's X-Hub-Signature-256: "sha256=" and the hex HMAC of the raw body. */
export function verifyGithub(secret: string | undefined, raw: string, header: string | null) {
	if (!secret || !header?.startsWith('sha256=')) return false;
	const want = Buffer.from(createHmac('sha256', secret).update(raw).digest('hex'));
	const got = Buffer.from(header.slice('sha256='.length));
	return got.length === want.length && timingSafeEqual(got, want);
}

type Payload = {
	action?: string;
	pull_request?: {
		number: number;
		/** I-256: names the intent at its end, "... (I-123)". */
		title?: string;
		head: { sha: string; ref: string; repo?: { full_name: string } | null };
		/** I-251: what live needs to switch auto-merge on. */
		base?: { ref: string };
		draft?: boolean;
		node_id?: string;
	};
	check_run?: { head_sha: string; pull_requests: { number: number; head: { ref: string } }[] };
	check_suite?: { head_sha: string; pull_requests: { number: number; head: { ref: string } }[] };
	sha?: string;
	workflow_run?: { name?: string; head_branch: string };
};

/** The PRs an event touches, each with the head it names when the payload says. */
export async function touched(
	ctx: OpContext,
	event: string,
	p: Payload
): Promise<{ number: number; head?: string }[]> {
	if (p.pull_request) return [{ number: p.pull_request.number, head: p.pull_request.head.sha }];
	const run = p.check_run ?? p.check_suite;
	if (run) return run.pull_requests.map((r) => ({ number: r.number, head: run.head_sha }));
	// A commit status names only its commit: the PRs whose head it is.
	if (event === 'status' && p.sha)
		return (
			await ctx.db.query<{ pr_number: number }>(
				'SELECT pr_number FROM pr_facts WHERE head_sha = $1',
				[p.sha]
			)
		).map((r) => ({ number: r.pr_number, head: p.sha }));
	return [];
}

/**
 * Whether an event can move a promotion or a branch the reconcile pass watches. I-246: only a
 * completed run of a workflow it heals; never its own, which woke the next run without end.
 */
export function wakesReconcile(event: string, p: Payload) {
	if (event === 'workflow_run')
		return p.action === 'completed' && Object.hasOwn(HEALED_WORKFLOWS, p.workflow_run?.name ?? '');
	const heads = [
		p.pull_request?.head.ref,
		...(p.check_run?.pull_requests ?? []).map((r) => r.head.ref),
		...(p.check_suite?.pull_requests ?? []).map((r) => r.head.ref)
	];
	return heads.some((h) => h?.startsWith('promote/'));
}

/** Reads the facts of these PRs once and stores them; a closed PR's row goes. */
export async function refresh(
	ctx: OpContext,
	prs: { number: number; head?: string }[],
	closed: number[] = []
) {
	if (closed.length)
		await ctx.db.query('DELETE FROM pr_facts WHERE pr_number = ANY($1::int[])', [closed]);
	const open = prs.filter((p) => !closed.includes(p.number));
	const forge = getForge();
	if (!forge || !open.length) return 0;
	const facts = await forge.pulls(open.map((p) => p.number));
	const rows = open
		.filter((p) => facts[p.number])
		.map((p) => ({ pr_number: p.number, head_sha: p.head ?? null, facts: facts[p.number] }));
	// One statement for every PR the event touched (no query per item).
	await ctx.db.query(
		`INSERT INTO pr_facts (pr_number, head_sha, facts)
		 SELECT r.pr_number, r.head_sha, r.facts FROM jsonb_to_recordset($1::jsonb)
		   AS r(pr_number int, head_sha text, facts jsonb)
		 ON CONFLICT (pr_number) DO UPDATE SET facts = excluded.facts, updated_at = now(),
		   head_sha = coalesce(excluded.head_sha, pr_facts.head_sha)`,
		[JSON.stringify(rows)]
	);
	return open.length;
}

/** I-246: a burst of deliveries wakes Reconcile once per window; the next window wakes it again. */
export const WAKE_WINDOW_MS = 60_000;

/** Claims this window's one wake: true for the first caller only (one row per window). */
async function claimWake(ctx: OpContext, now: number) {
	const [won] = await ctx.db.query(
		`INSERT INTO github_delivery (id, event) VALUES ($1, 'reconcile-now')
		 ON CONFLICT (id) DO NOTHING RETURNING id`,
		[`reconcile-now:${Math.floor(now / WAKE_WINDOW_MS)}`]
	);
	return Boolean(won);
}

/** One delivery: once per id; the PRs it touches refreshed; a promotion's event wakes reconcile. */
export async function applyDelivery(
	ctx: OpContext,
	id: string,
	event: string,
	p: Payload,
	now = Date.now()
) {
	const [fresh] = await ctx.db.query(
		`INSERT INTO github_delivery (id, event) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING RETURNING id`,
		[id, event]
	);
	if (!fresh) return { duplicate: true };
	const linked = await linkOnOpen(ctx, event, p);
	const prs = await touched(ctx, event, p);
	const closed = p.pull_request && p.action === 'closed' ? [p.pull_request.number] : [];
	const refreshed = await refresh(ctx, prs, closed);
	const merging = await switchAutoMerge(ctx, event, p);
	const wake = wakesReconcile(event, p) && (await claimWake(ctx, now));
	if (wake)
		await getForge()
			?.dispatch?.('reconcile-now', {})
			.catch((e: Error) => log('warn', 'github.reconcile_wake_failed', { error: e }));
	return { refreshed, closed: closed.length, woke: wake, merging, linked };
}

/** The pull_request actions after which the PR's title may name its intent anew. */
const LINK_ON = ['opened', 'reopened', 'edited'];

/**
 * I-256: live hears of a PR first, so it links the PR to the intent its title names right here,
 * seconds before a cloud worker boots and looks for it (cloud/worker.md); the first gate run's link
 * (api/ops/ci.ts) stays as the fallback for a lost delivery.
 */
async function linkOnOpen(ctx: OpContext, event: string, p: Payload) {
	const pr = p.pull_request;
	if (event !== 'pull_request' || !pr?.title || !LINK_ON.includes(p.action ?? '')) return null;
	const [linked] = await ctx.db.query('SELECT 1 FROM intent WHERE pr_number = $1', [pr.number]);
	if (linked) return null;
	return linkPrByTitle(ctx, pr.number, pr.title, pr.head.ref, "GitHub's pull_request delivery");
}

/** The pull_request actions after which a ready PR's auto-merge is switched on (again). */
const MERGE_ON = ['opened', 'reopened', 'ready_for_review', 'synchronize'];

/**
 * I-251: a ready PR into main from this repository gets GitHub's auto-merge switched on by live,
 * through the outbox, on each of these actions (a push can switch it off); GitHub merges once the
 * required checks pass. Drafts, other bases and forks are left alone.
 */
export async function switchAutoMerge(ctx: OpContext, event: string, p: Payload) {
	const pr = p.pull_request;
	if (event !== 'pull_request' || !pr || !MERGE_ON.includes(p.action ?? '')) return false;
	if (pr.draft || pr.base?.ref !== 'main' || !pr.node_id) return false;
	if (pr.head.repo?.full_name !== config.github.repository) return false;
	const sent = await send(ctx, {
		kind: 'automerge',
		pr: { number: pr.number, node: pr.node_id, head: pr.head.sha }
	});
	return sent !== 'none';
}

/** The fallback: every open intent's PR read again (one GitHub call), old deliveries dropped. */
export async function refreshOpen(ctx: OpContext) {
	const open = await ctx.db.query<{ pr_number: number }>(
		`SELECT pr_number::int AS pr_number FROM intent
		 WHERE pr_number IS NOT NULL AND state IN ('idea', 'defined', 'working')`
	);
	await ctx.db.query(`DELETE FROM pr_facts WHERE pr_number <> ALL($1::int[])`, [
		open.map((o) => o.pr_number)
	]);
	await ctx.db.query(`DELETE FROM github_delivery WHERE received_at < now() - interval '7 days'`);
	const refreshed = await refresh(
		ctx,
		open.map((o) => ({ number: o.pr_number }))
	).catch((e: Error) => {
		log('warn', 'github.refresh_failed', { error: e });
		return 0;
	});
	return { open: open.length, refreshed };
}

/** I-220: the PR facts the board follows, pushed as they change. */
export const PRS_SQL = 'SELECT pr_number, facts FROM pr_facts ORDER BY pr_number';

export const githubOps = [
	defineOp({
		name: 'intent.live_prs',
		kind: 'query',
		description:
			"A live subscription to what each open PR waits on (conflict, review, queue, checks), kept current by GitHub's webhook.",
		input: z.object({}),
		run: (ctx) => ctx.live.expose({ sql: PRS_SQL, params: [] })
	})
];
