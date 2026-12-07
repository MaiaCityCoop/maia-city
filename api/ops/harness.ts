// I-74: the harness measures itself. Four numbers over a time window, computed only from what the
// board already records: state records in the trace, the judge's verdicts and the claims.
import * as z from 'zod';
import { defineOp } from './registry';

const DAY = 86_400_000;

/** The value at a fraction of the sorted list (nearest rank), or null when it is empty. */
function rank(sorted: number[], q: number): number | null {
	if (!sorted.length) return null;
	return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
}
const ratio = (n: number, of: number) => (of ? Math.round((n / of) * 1000) / 1000 : null);
const hours = (ms: number) => Math.round((ms / 3_600_000) * 10) / 10;

export const harnessOps = [
	defineOp({
		name: 'harness.metrics',
		kind: 'query',
		role: 'admin',
		description:
			"How the harness itself performs in a window (default the last 7 days; from and to as ISO times): idea to live (hours from an intent's creation to its move to live: count, median, p80), revert rate (intents handed back after a red main or next, per merge), gate failure rate (failed verdicts per verdict, on PRs and on main) and expired claims (leases that ran out while still held). From the trace, verdicts and claims only.",
		input: z.object({ from: z.iso.datetime().optional(), to: z.iso.datetime().optional() }),
		run: async (ctx, { from, to }) => {
			const end = to ? new Date(to) : new Date();
			const start = from ? new Date(from) : new Date(end.getTime() - 7 * DAY);
			const window = [start.toISOString(), end.toISOString()];
			const [live, flow, verdicts, claims] = await Promise.all([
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
				)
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
				expired_claims: claims[0].expired
			};
		}
	})
];
