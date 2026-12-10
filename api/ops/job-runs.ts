// I-277: live keeps a log of its Neon scheduled runs, so missed runs can be counted. The job router
// writes one row per run (path, started, ended, ok); throughput reads the cron slots in a window that
// had no run. neon.ts's triggers are the source; SCHEDULE mirrors them and a gate holds the two equal.
import { log } from '../log';
import type { OpContext } from './registry';

/** Each scheduled path and its cron, as neon.ts's triggers say. */
export const SCHEDULE: Record<string, string> = {
	'/jobs/actors': '* * * * *',
	'/jobs/reconcile': '*/10 * * * *',
	'/jobs/thumbnails': '*/10 * * * *',
	'/jobs/watch': '5-59/10 * * * *'
};

const KEEP_MS = 30 * 86_400_000;

/**
 * I-308: the least time between two runs of each job path, about half its schedule's period. A job
 * is public (Neon's schedule sends no secret) and reads third parties (GitHub, Zernio, Polar), so a
 * call sooner than this after the last one does nothing: anyone may call, but no oftener than this.
 */
export const MIN_INTERVAL_S: Record<string, number> = {
	'/jobs/actors': 30,
	'/jobs/reconcile': 300,
	'/jobs/thumbnails': 300,
	'/jobs/pr-facts': 300,
	'/jobs/watch': 300
};

/**
 * Takes the path's slot: true when its last run began at least MIN_INTERVAL_S ago (or never), and
 * that run is now; false otherwise. One statement, so two callers at once cannot both take it.
 */
export async function takeSlot(ctx: OpContext, path: string): Promise<boolean> {
	const interval = MIN_INTERVAL_S[path];
	if (interval === undefined) return false;
	const taken = await ctx.db.query(
		`INSERT INTO job_slot (path, at) VALUES ($1, now())
		 ON CONFLICT (path) DO UPDATE SET at = now()
		 WHERE job_slot.at <= now() - make_interval(secs => $2)
		 RETURNING path`,
		[path, interval]
	);
	return taken.length > 0;
}

/** One field of a cron (minute or hour): *, n, a-b, with an optional /step, comma separated. */
function field(spec: string, max: number): Set<number> {
	const out = new Set<number>();
	for (const part of spec.split(',')) {
		const [range = '', stepText] = part.split('/');
		const step = stepText === undefined ? 1 : Number(stepText);
		const [lo, hi] =
			range === '*'
				? [0, max]
				: range.includes('-')
					? range.split('-').map(Number)
					: [Number(range), Number(range)];
		if (![lo, hi, step].every(Number.isInteger) || step < 1 || lo! < 0 || hi! > max || lo! > hi!)
			throw new Error(`cron field not understood: ${spec}`);
		for (let v = lo!; v <= hi!; v += step) out.add(v);
	}
	return out;
}

/** A cron of minute and hour (UTC); day, month and weekday must be *. Answers whether a minute matches. */
export function cronMatcher(cron: string): (at: number) => boolean {
	const parts = cron.trim().split(/\s+/);
	if (parts.length !== 5 || parts.slice(2).some((p) => p !== '*'))
		throw new Error(`cron not understood: ${cron}`);
	const minutes = field(parts[0]!, 59);
	const hours = field(parts[1]!, 23);
	return (at) => {
		const d = new Date(at);
		return minutes.has(d.getUTCMinutes()) && hours.has(d.getUTCHours());
	};
}

/** The cron's slots from start to end (minutes), each with the next slot as its end. */
export function slots(cron: string, start: number, end: number): { at: number; until: number }[] {
	const match = cronMatcher(cron);
	const times: number[] = [];
	for (let t = Math.ceil(start / 60_000) * 60_000; t < end + 2 * 86_400_000; t += 60_000) {
		if (!match(t)) continue;
		times.push(t);
		if (t >= end) break;
	}
	return times.slice(0, -1).map((at, i) => ({ at, until: times[i + 1]! }));
}

/** Writes one run of a scheduled job and drops what is older than 30 days, in one statement. */
export async function logRun(
	ctx: OpContext,
	run: { path: string; started: Date; ended: Date; ok: boolean }
): Promise<void> {
	if (!(run.path in SCHEDULE)) return;
	try {
		await ctx.db.query(
			`WITH gone AS (DELETE FROM job_run WHERE started_at < $5)
			 INSERT INTO job_run (path, started_at, ended_at, ok) VALUES ($1, $2, $3, $4)
			 ON CONFLICT (path, started_at) DO NOTHING`,
			[
				run.path,
				run.started.toISOString(),
				run.ended.toISOString(),
				run.ok,
				new Date(run.started.getTime() - KEEP_MS).toISOString()
			]
		);
	} catch (e) {
		log('warn', 'job_run.unlogged', { path: run.path, error: (e as Error).message });
	}
}

/**
 * The closed cron slots in the window with no run, per path, counted from each path's first logged
 * run (before it, nothing was logging). Null when the log holds no run at all.
 */
export async function missedRuns(
	ctx: OpContext,
	w: { start: number; end: number },
	now = Date.now()
): Promise<{ total: number; by_path: Record<string, number> } | null> {
	const rows = await ctx.db.query<{ path: string; started_at: string; first: string }>(
		`SELECT r.path, r.started_at, f.first FROM (
		   SELECT path, min(started_at) AS first FROM job_run GROUP BY path) f
		 LEFT JOIN job_run r ON r.path = f.path AND r.started_at >= $1 AND r.started_at < $2`,
		[new Date(w.start).toISOString(), new Date(w.end).toISOString()]
	);
	if (!rows.length) return null;
	const by_path: Record<string, number> = {};
	for (const [path, cron] of Object.entries(SCHEDULE)) {
		const mine = rows.filter((r) => r.path === path);
		if (!mine.length) continue;
		const from = Math.max(w.start, new Date(mine[0]!.first).getTime());
		const to = Math.min(w.end, now);
		const runs = mine
			.filter((r) => r.started_at)
			.map((r) => new Date(r.started_at).getTime())
			.sort((a, b) => a - b);
		let i = 0;
		let missed = 0;
		for (const s of slots(cron, from, to)) {
			while (i < runs.length && runs[i]! < s.at) i++;
			if (s.until <= to && !(i < runs.length && runs[i]! < s.until)) missed++;
		}
		if (missed) by_path[path] = missed;
	}
	return { total: Object.values(by_path).reduce((a, b) => a + b, 0), by_path };
}
