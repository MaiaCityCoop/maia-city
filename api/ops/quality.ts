// I-302: quality beside speed. Throughput is the measure, quality its constraint (I-273): beside
// merges per day, harness.metrics always shows the revert rate, red mains, gate failures on main,
// expired claims and the gates main left unmeasured, each against the window before, so a faster
// pipeline that lets more through reads as weaker. The rates are harness.metrics' own (one copy).
import { plannedGates } from './gates';
import { UNMET } from './needs';
import type { OpContext } from './registry';
import { DAY, ratio, round, type Win } from './throughput';

/**
 * I-351: a lost claim, over claim c and its intent i, for the window $1..$2: the lease ran out while
 * still held, on an intent its worker left nothing pending on. A worker stops on purpose after its PR
 * opens (the PR signals watch it), after intent.ask (a person decides) and when its needs have not
 * landed; those lapses are planned, as the intent stands now. What is left is a worker that died.
 */
export const LOST = `c.holder IS NOT NULL AND c.expires_at >= $1 AND c.expires_at < least($2::timestamptz, now())
	AND i.pr_number IS NULL AND i.needs_decision IS NULL
	AND NOT EXISTS (SELECT 1 FROM intent_need n JOIN intent x ON x.id = n.need_id
	                WHERE n.intent_id = i.id AND ${UNMET})`;

/** The intents of the lost claims in a window, newest lapse first (I-351). */
export const lostClaims = (ctx: OpContext, window: string[]) =>
	ctx.db.query<{ intent: string; name: string }>(
		`SELECT i.id AS intent, 'I-' || i.seq AS name FROM claim c JOIN intent i ON i.id = c.intent_id
		 WHERE ${LOST} ORDER BY c.expires_at DESC`,
		window
	);

/** The counts a window's quality is read from: trace, verdicts and claims. */
export async function rates(ctx: OpContext, window: string[]) {
	const [flow, verdicts, claims] = await Promise.all([
		ctx.db.query<{ merged: number; reverted: number }>(
			`SELECT count(*) FILTER (WHERE kind = 'state' AND title LIKE '% -> merged')::int AS merged,
			        count(*) FILTER (WHERE kind = 'note' AND title LIKE 'PR #% cleared: back to a worker')::int AS reverted
			 FROM trace WHERE at >= $1 AND at < $2`,
			window
		),
		ctx.db.query<{
			pr: number;
			pr_failed: number;
			main: number;
			main_failed: number;
			red_mains: number;
		}>(
			`SELECT count(*) FILTER (WHERE pr_number IS NOT NULL)::int AS pr,
			        count(*) FILTER (WHERE pr_number IS NOT NULL AND NOT pass)::int AS pr_failed,
			        count(*) FILTER (WHERE ref = 'refs/heads/main')::int AS main,
			        count(*) FILTER (WHERE ref = 'refs/heads/main' AND NOT pass)::int AS main_failed,
			        count(DISTINCT commit_sha) FILTER (WHERE ref = 'refs/heads/main' AND NOT pass)::int AS red_mains
			 FROM verdict WHERE at >= $1 AND at < $2`,
			window
		),
		ctx.db.query<{ expired: number }>(
			`SELECT count(*)::int AS expired FROM claim c JOIN intent i ON i.id = c.intent_id
			 WHERE ${LOST}`,
			window
		)
	]);
	return { ...flow[0]!, ...verdicts[0]!, expired: claims[0]!.expired };
}
export type Rates = Awaited<ReturnType<typeof rates>>;

/**
 * I-302: every gate main must measure (the plan without a PR: active global gates and those of
 * delivered intents) that has no verdict on either of main's last two judged commits, though it was
 * active before the older one: active but unmeasured on main for more than one merge.
 */
export async function unmeasuredOnMain(ctx: OpContext): Promise<string[]> {
	const last = await ctx.db.query<{ commit_sha: string; first: string }>(
		`SELECT commit_sha, min(at) AS first FROM verdict WHERE ref = 'refs/heads/main'
		 GROUP BY commit_sha ORDER BY max(at) DESC LIMIT 2`
	);
	if (last.length < 2) return [];
	const gates = (await plannedGates(ctx, null)) as { gate_id: string; name: string }[];
	if (!gates.length) return [];
	const rows = await ctx.db.query<{ id: string }>(
		`SELECT g.id FROM gate g
		 WHERE g.id = ANY($1::uuid[])
		   AND NOT EXISTS (SELECT 1 FROM verdict v WHERE v.gate_id = g.id AND v.ref = 'refs/heads/main'
		                   AND v.commit_sha = ANY($2::text[]))
		   AND coalesce((SELECT max(c.applied_at) FROM gate_change c WHERE c.gate_id = g.id), '-infinity') < $3`,
		[gates.map((g) => g.gate_id), last.map((l) => l.commit_sha), last[1]!.first]
	);
	const missing = new Set(rows.map((r) => r.id));
	return gates.filter((g) => missing.has(g.gate_id)).map((g) => g.name);
}

/** The quality numbers of one window, each a count or a rate where more is worse. */
function numbers(r: Rates, w: Win) {
	return {
		merged_per_day: round(r.merged / ((w.end - w.start) / DAY), 2),
		revert_rate: ratio(r.reverted, r.merged) ?? 0,
		red_mains: r.red_mains,
		main_gate_failures: r.main_failed,
		expired_claims: r.expired
	};
}
type Numbers = ReturnType<typeof numbers>;
/** The quality numbers a rise of which is a signal, like a ceiling (merges per day is not one). */
export const WORSE_WHEN_HIGHER = [
	'revert_rate',
	'red_mains',
	'main_gate_failures',
	'expired_claims'
] as const;

/** Which quality numbers rose since the window before, and any gate main left unmeasured. */
export function risingOf(now: Numbers, before: Numbers, unmeasured: string[]): string[] {
	const up = WORSE_WHEN_HIGHER.filter((k) => now[k] > before[k]);
	return unmeasured.length ? [...up, 'unmeasured_on_main'] : [...up];
}

/** I-302: this window's quality, the window before of the same length, and what rose. */
export async function qualityOf(ctx: OpContext, w: Win, current?: Rates) {
	const len = w.end - w.start;
	const prev = { start: w.start - len, end: w.start };
	const iso = (x: Win) => [new Date(x.start).toISOString(), new Date(x.end).toISOString()];
	const [r, p, unmeasured] = await Promise.all([
		current ?? rates(ctx, iso(w)),
		rates(ctx, iso(prev)),
		unmeasuredOnMain(ctx)
	]);
	const now = numbers(r, w);
	const before = numbers(p, prev);
	return {
		...now,
		unmeasured_on_main: unmeasured,
		before,
		rising: risingOf(now, before, unmeasured),
		counts: r,
		source:
			"the trace (merges, 'PR #<n> cleared: back to a worker'), verdicts on main (red mains are main commits with a failed verdict) and claims; before is the window of the same length just before"
	};
}
