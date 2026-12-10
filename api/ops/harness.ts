// I-74: the harness measures itself. Four numbers over a time window, computed only from what the
// board already records: state records in the trace, the judge's verdicts and the claims.
// I-274: throughput, stage 0 of I-273: time in every stage, workers at once, what a merge costs and
// every hard ceiling with its use. From live's own records first (trace, verdicts, outbox); GitHub's
// run timing only where live has none, read through the forge. Each block names its source.
import * as z from 'zod';
import { config } from '../config';
import { getForge, type Forge, type RunTime } from '../forge';
import { BUDGET } from './forge-outbox';
import { defineOp, type OpContext } from './registry';

const DAY = 86_400_000;

/** The value at a fraction of the sorted list (nearest rank), or null when it is empty. */
function rank(sorted: number[], q: number): number | null {
	if (!sorted.length) return null;
	return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
}
const ratio = (n: number, of: number) => (of ? Math.round((n / of) * 1000) / 1000 : null);
const hours = (ms: number) => Math.round((ms / 3_600_000) * 10) / 10;
const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/** The trace records that mark where an intent is, in the order its stages run (MARK_SQL reads them). */
const MARKS = [
	'delegated',
	'claimed',
	'defined',
	'pr',
	'merged',
	'proposal',
	'signed',
	'live'
] as const;
type Mark = (typeof MARKS)[number];

/** Every mark of the intents that had one in the window, up to its end (stages start earlier). */
const MARK_SQL = `WITH m AS (
	SELECT x.intent, x.at, CASE
	  WHEN x.title LIKE 'Delegated to %' THEN 'delegated'
	  WHEN x.title LIKE 'Claimed by %' THEN 'claimed'
	  WHEN x.kind = 'state' AND x.title LIKE '% -> defined' THEN 'defined'
	  WHEN x.title LIKE 'PR #% linked by its title' OR x.title LIKE 'Delegation cleared: PR #% opened' THEN 'pr'
	  WHEN x.kind = 'state' AND x.title LIKE '% -> merged' THEN 'merged'
	  WHEN x.kind = 'state' AND x.title LIKE '% -> proposal' THEN 'proposal'
	  WHEN x.kind = 'state' AND x.title LIKE '% -> shipping' THEN 'signed'
	  WHEN x.kind = 'state' AND x.title LIKE '% -> live' THEN 'live' END AS mark
	FROM (SELECT r.to_id AS intent, t.title, t.kind, t.at
	      FROM trace t JOIN ref r ON r.from_id = t.id AND r.rel = 'about'
	      JOIN intent i ON i.id = r.to_id
	      WHERE t.at < $2) x)
 SELECT intent, mark, at FROM m
 WHERE mark IS NOT NULL AND intent IN (SELECT intent FROM m WHERE mark IS NOT NULL AND at >= $1)`;

/** Each stage: from one mark to the next one of the same intent (the latest start before its end). */
export const STAGES = {
	waiting: ['delegated', 'claimed'],
	define: ['claimed', 'defined'],
	working: ['defined', 'pr'],
	pr_open: ['pr', 'merged'],
	to_proposal: ['merged', 'proposal'],
	to_signed: ['proposal', 'signed'],
	to_live: ['signed', 'live']
} as const satisfies Record<string, readonly [Mark, Mark]>;

type Event = { intent: string; mark: Mark; at: number };

/** Count, median and p80 hours of a list of durations. */
function spread(ms: number[]) {
	const sorted = [...ms].sort((a, b) => a - b);
	return {
		count: sorted.length,
		median_hours: sorted.length ? hours(rank(sorted, 0.5)!) : null,
		p80_hours: sorted.length ? hours(rank(sorted, 0.8)!) : null
	};
}

/** Per intent, the marks in time order. */
function byIntent(events: Event[]) {
	const out = new Map<string, Event[]>();
	for (const e of events) out.set(e.intent, [...(out.get(e.intent) ?? []), e]);
	for (const list of out.values()) list.sort((a, b) => a.at - b.at);
	return out;
}

/** The durations of a stage whose end falls in the window. */
function stageTimes(intents: Map<string, Event[]>, [from, to]: readonly [Mark, Mark], w: Win) {
	const out: number[] = [];
	for (const list of intents.values())
		list.forEach((e, i) => {
			if (e.mark !== to || e.at < w.start || e.at >= w.end) return;
			const start = list.slice(0, i).findLast((s) => s.mark === from);
			if (start) out.push(e.at - start.at);
		});
	return out;
}

/** Work spans: from the first claim after the previous merge to the merge (or the window's end). */
function workSpans(intents: Map<string, Event[]>, w: Win) {
	const spans: { start: number; end: number; merged: boolean }[] = [];
	for (const list of intents.values()) {
		let start: number | null = null;
		for (const e of list) {
			if (e.mark === 'claimed' && start === null) start = e.at;
			if (e.mark === 'merged' && start !== null) {
				spans.push({ start, end: e.at, merged: true });
				start = null;
			}
		}
		if (start !== null) spans.push({ start, end: w.end, merged: false });
	}
	return spans;
}

/** The most spans open at one moment, within the window. */
function peak(spans: { start: number; end: number }[], w: Win) {
	const edges = spans
		.map((s) => ({ start: Math.max(s.start, w.start), end: Math.min(s.end, w.end) }))
		.filter((s) => s.end > s.start)
		.flatMap((s) => [
			{ at: s.start, d: 1 },
			{ at: s.end, d: -1 }
		])
		.sort((a, b) => a.at - b.at || a.d - b.d);
	let open = 0;
	let most = 0;
	for (const e of edges) most = Math.max(most, (open += e.d));
	return most;
}

/** The most times within any span of the given length (sorted ascending). */
function busiest(times: number[], span: number) {
	let most = 0;
	for (let i = 0, j = 0; j < times.length; j++) {
		while (times[j]! - times[i]! >= span) i++;
		most = Math.max(most, j - i + 1);
	}
	return most;
}

type Win = { start: number; end: number };

/** One hard limit and how much of it the window used at its busiest; null where nothing records it. */
export type Ceiling = {
	name: string;
	used: number | null;
	limit: number;
	use: number | null;
	refused?: number;
	source: string;
};
const ceiling = (
	name: string,
	used: number | null,
	limit: number,
	source: string,
	refused?: number
): Ceiling => ({
	name,
	used,
	limit,
	use: used === null ? null : ratio(used, limit),
	...(refused === undefined ? {} : { refused }),
	source
});

/** GitHub's run timing, read once per forge and window start (to the ten minutes), read-only. */
const RUNS_TTL = 10 * 60_000;
const runCache = new WeakMap<Forge, Map<number, { at: number; runs: RunTime[] }>>();
async function runTimes(since: number): Promise<RunTime[] | null> {
	const forge = getForge();
	if (!forge?.runTimes) return null;
	const key = Math.floor(since / RUNS_TTL);
	const cache = runCache.get(forge) ?? new Map();
	runCache.set(forge, cache);
	const hit = cache.get(key);
	if (hit && Date.now() - hit.at < RUNS_TTL) return hit.runs;
	const runs = await forge.runTimes(since);
	cache.set(key, { at: Date.now(), runs });
	return runs;
}

/** What throughput reads: the marks, PR verdicts, fix rounds, the outbox and GitHub's run timing. */
async function read(ctx: OpContext, w: Win, window: string[]) {
	const [events, verdicts, fixes, outbox, runs] = await Promise.all([
		ctx.db.query<{ intent: string; mark: Mark; at: Date }>(MARK_SQL, window),
		ctx.db.query<{ n: number }>(
			`SELECT count(*)::int AS n FROM verdict WHERE pr_number IS NOT NULL AND at >= $1 AND at < $2`,
			window
		),
		ctx.db.query<{ n: number }>(
			`SELECT count(*)::int AS n FROM trace WHERE title LIKE 'Fix round%' AND at >= $1 AND at < $2`,
			window
		),
		ctx.db.query<{ adapter: string; sent_at: Date | null; attempts: number }>(
			`SELECT adapter, sent_at, attempts FROM forge_outbox
			 WHERE (sent_at >= $1 AND sent_at < $2) OR (attempts > 0 AND created_at >= $1 AND created_at < $2)`,
			window
		),
		runTimes(w.start)
	]);
	return {
		events: events.map((e) => ({ ...e, at: new Date(e.at).getTime() })),
		verdicts: verdicts[0]!.n,
		fixes: fixes[0]!.n,
		outbox,
		runs
	};
}
type Read = Awaited<ReturnType<typeof read>>;

/** Merged and live per day, hours in each stage, workers at once. */
function flowOf(r: Read, w: Win) {
	const intents = byIntent(r.events);
	const count = (m: Mark) =>
		r.events.filter((e) => e.mark === m && e.at >= w.start && e.at < w.end).length;
	const days = (w.end - w.start) / DAY;
	const spans = workSpans(intents, w);
	const busy = spans.reduce(
		(n, s) => n + Math.max(0, Math.min(s.end, w.end) - Math.max(s.start, w.start)),
		0
	);
	return {
		merged: count('merged'),
		live: count('live'),
		merged_per_day: round(count('merged') / days, 2),
		live_per_day: round(count('live') / days, 2),
		stages: Object.fromEntries(
			Object.entries(STAGES).map(([k, pair]) => [k, spread(stageTimes(intents, pair, w))])
		) as Record<keyof typeof STAGES, ReturnType<typeof spread>>,
		workers: { peak: peak(spans, w), average: round(busy / (w.end - w.start), 2) },
		spans,
		source:
			'the trace: delegated, claimed, state moves and PR links; a worker is busy from its claim to the merge'
	};
}

/** Gate verdicts, CI minutes, worker minutes and fix rounds per merge. */
function costOf(r: Read, w: Win, merged: number, spans: ReturnType<typeof workSpans>) {
	const per = (n: number, places = 1) => (merged ? round(n / merged, places) : null);
	const ci = r.runs?.filter((x) => x.started >= w.start && x.started < w.end) ?? null;
	const ciMs = ci?.reduce((n, x) => n + (x.ended === null ? 0 : x.ended - x.started), 0) ?? 0;
	const done = spans.filter((s) => s.merged && s.end >= w.start && s.end < w.end);
	const github = "GitHub's run timing through the forge";
	return {
		merges: merged,
		gate_verdicts: per(r.verdicts),
		ci_minutes: ci ? per(ciMs / 60_000) : null,
		worker_minutes: done.length
			? round(done.reduce((n, s) => n + s.end - s.start, 0) / done.length / 60_000, 1)
			: null,
		fix_rounds: per(r.fixes, 2),
		source: `verdicts and 'Fix round' records on live; worker minutes from claim to merge; CI minutes from ${ci ? github : 'nowhere (no forge here)'}`
	};
}

const OUTBOX = 'the outbox (live keeps sent rows a day)';

/** Every hard ceiling with its busiest use in the window. */
function ceilingsOf(r: Read, w: Win): Ceiling[] {
	const sent = (adapter: string) =>
		r.outbox
			.filter((o) => o.adapter === adapter && o.sent_at)
			.map((o) => new Date(o.sent_at!).getTime())
			.sort((a, b) => a - b);
	const refused = (adapter: string) =>
		r.outbox.filter((o) => o.adapter === adapter && o.attempts > 0).length;
	const fires = busiest(sent('claudeTasks'), 3_600_000);
	const github = sent('github');
	const now = Date.now();
	const actions = r.runs
		? peak(
				r.runs.map((x) => ({ start: x.started, end: x.ended ?? now })),
				w
			)
		: null;
	const cw = config.cloudWorker;
	return [
		ceiling(
			'worker_fires_per_hour',
			fires,
			cw.firesPerHour,
			`${OUTBOX}: fires sent in the busiest hour`,
			refused('claudeTasks')
		),
		ceiling(
			'claude_task_per_hour',
			fires,
			cw.taskPerHour,
			`${OUTBOX}: our fires against Claude's limit per task`
		),
		ceiling(
			'claude_account_per_hour',
			fires,
			cw.accountPerHour,
			`${OUTBOX}: our fires only; the account's other runs are not seen`
		),
		ceiling(
			'github_writes_per_minute',
			busiest(github, 60_000),
			BUDGET.perMinute,
			`${OUTBOX}: writes sent in the busiest minute; refused counts those GitHub paused`,
			refused('github')
		),
		ceiling(
			'github_writes_per_hour',
			busiest(github, 3_600_000),
			BUDGET.perHour,
			`${OUTBOX}: writes sent in the busiest hour`,
			refused('github')
		),
		ceiling(
			'actions_at_once',
			actions,
			config.github.actionsAtOnce,
			actions === null
				? 'unknown: no forge here'
				: "GitHub's run timing through the forge: workflow runs at once (each is at least one job)"
		),
		ceiling(
			'neon_schedule_missed',
			null,
			0,
			'not recorded yet: live keeps no log of its scheduled runs'
		)
	];
}

/** I-274: flow, cost per merge, and every ceiling with the nearest named. */
async function throughput(ctx: OpContext, w: Win, window: string[]) {
	const r = await read(ctx, w, window);
	const { spans, ...flow } = flowOf(r, w);
	const ceilings = ceilingsOf(r, w);
	const nearest = ceilings
		.filter((c) => c.use !== null)
		.reduce<Ceiling | null>((a, c) => (!a || c.use! > a.use! ? c : a), null);
	return {
		flow,
		cost_per_merge: costOf(r, w, flow.merged, spans),
		ceilings,
		nearest: nearest?.name ?? null
	};
}

export const harnessOps = [
	defineOp({
		name: 'harness.metrics',
		kind: 'query',
		description:
			"How the harness itself performs in a window (default the last 7 days; from and to as ISO times): idea to live (hours from an intent's creation to its move to live: count, median, p80), revert rate (intents handed back after a red main or next, per merge), gate failure rate (failed verdicts per verdict, on PRs and on main) and expired claims (leases that ran out while still held). I-274: flow (merged and live per day; hours in each stage, waiting, define, working, pr_open, to_proposal, to_signed, to_live, count, median and p80; workers at once, peak and average), cost_per_merge (gate verdicts, CI minutes, worker minutes from claim to merge, fix rounds), ceilings (each hard limit, its busiest use in the window and where that comes from) and nearest (the ceiling closest to its limit). From the trace, verdicts, claims and the outbox; CI minutes and Actions at once from GitHub's run timing (null without a forge).",
		input: z.object({ from: z.iso.datetime().optional(), to: z.iso.datetime().optional() }),
		run: async (ctx, { from, to }) => {
			const end = to ? new Date(to) : new Date();
			const start = from ? new Date(from) : new Date(end.getTime() - 7 * DAY);
			const window = [start.toISOString(), end.toISOString()];
			const [live, flow, verdicts, claims, more] = await Promise.all([
				ctx.db.query<{ ms: string }>(
					`SELECT (extract(epoch FROM t.at - i.created_at) * 1000)::bigint AS ms
					 FROM trace t JOIN ref r ON r.from_id = t.id AND r.rel = 'about'
					 JOIN intent i ON i.id = r.to_id
					 WHERE t.kind = 'state' AND t.title LIKE '% -> live' AND t.at >= $1 AND t.at < $2`,
					window
				),
				ctx.db.query<{ merged: number; reverted: number }>(
					`SELECT count(*) FILTER (WHERE kind = 'state' AND title LIKE '% -> merged')::int AS merged,
					        count(*) FILTER (WHERE kind = 'note' AND title LIKE 'PR #% cleared: back to a worker')::int AS reverted
					 FROM trace WHERE at >= $1 AND at < $2`,
					window
				),
				ctx.db.query<{ pr: number; pr_failed: number; main: number; main_failed: number }>(
					`SELECT count(*) FILTER (WHERE pr_number IS NOT NULL)::int AS pr,
					        count(*) FILTER (WHERE pr_number IS NOT NULL AND NOT pass)::int AS pr_failed,
					        count(*) FILTER (WHERE ref = 'refs/heads/main')::int AS main,
					        count(*) FILTER (WHERE ref = 'refs/heads/main' AND NOT pass)::int AS main_failed
					 FROM verdict WHERE at >= $1 AND at < $2`,
					window
				),
				ctx.db.query<{ expired: number }>(
					`SELECT count(*)::int AS expired FROM claim
					 WHERE holder IS NOT NULL AND expires_at >= $1 AND expires_at < least($2::timestamptz, now())`,
					window
				),
				throughput(ctx, { start: start.getTime(), end: end.getTime() }, window)
			]);
			const durations = live.map((r) => Number(r.ms)).sort((a, b) => a - b);
			const f = flow[0];
			const v = verdicts[0];
			return {
				from: window[0],
				to: window[1],
				idea_to_live: {
					count: durations.length,
					median_hours: durations.length ? hours(rank(durations, 0.5)!) : null,
					p80_hours: durations.length ? hours(rank(durations, 0.8)!) : null
				},
				revert_rate: { merged: f.merged, reverted: f.reverted, rate: ratio(f.reverted, f.merged) },
				gate_failure_rate: {
					pr: { verdicts: v.pr, failed: v.pr_failed, rate: ratio(v.pr_failed, v.pr) },
					main: { verdicts: v.main, failed: v.main_failed, rate: ratio(v.main_failed, v.main) }
				},
				expired_claims: claims[0].expired,
				...more
			};
		}
	})
];
