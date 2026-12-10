// I-101: scheduled jobs. Neon's schedule trigger (neon.ts) calls these every 4 hours. Each runs
// only what is due, takes no input and returns counts only, so a call from anyone else can do no
// more than the schedule itself would: it needs no secret.
import { Hono } from 'hono';
import type { User } from '../identity';
import { contextFor } from '../ops';
import { run as runActors } from '../ops/actors';
import { keepTicks } from '../ops/actor-ticks';
import { refreshOpen } from '../ops/github-events';
import { reconcileLive } from '../ops/reconcile-live';
import { logRun } from '../ops/job-runs';
import { backfillThumbnails } from '../ops/thumbnails';
import { watch } from '../ops/watch';

/** The schedule acts as no one: not an agent, not a person who could switch a paid job on. */
const SCHEDULE: User = {
	id: 'schedule',
	name: 'schedule',
	role: 'traveler',
	liveRole: 'traveler',
	agent: false
};

export const jobs = new Hono();

// I-277: every scheduled run is logged (path, started, ended, ok), so missed runs can be counted.
jobs.use('*', async (c, next) => {
	const started = new Date();
	await next();
	const ok = !c.error && c.res.status < 400;
	await logRun(contextFor(SCHEDULE), { path: c.req.path, started, ended: new Date(), ok });
});

// I-220: every open PR's state read again, in case a GitHub delivery was lost; called by the
// reconcile pass each run. Counts out.
jobs.on(['GET', 'POST'], '/pr-facts', async (c) => c.json(await refreshOpen(contextFor(SCHEDULE))));

// I-261: the actor engine's pass, every minute: due messages are handled within a time budget, then
// the one outbox (I-249) sends what waits; counts out. I-267: then every ticking actor's next tick is
// kept (billing's hourly reconcile, the brain's upkeep), due on a later pass.
jobs.on(['GET', 'POST'], '/actors', async (c) => {
	const ctx = contextFor(SCHEDULE);
	const pass = await runActors(ctx, { budgetMs: 30_000 });
	return c.json({ ...pass, ticks: await keepTicks(ctx) });
});

// I-252: the healing pass, from live: re-runs, cancels and starts what the pipeline misses; counts out.
jobs.on(['GET', 'POST'], '/reconcile', async (c) =>
	c.json(await reconcileLive(contextFor(SCHEDULE)))
);

// I-271: the pipeline watch: every signal measured, a crossed one traced and the watcher fired.
jobs.on(['GET', 'POST'], '/watch', async (c) => c.json(await watch(contextFor(SCHEDULE))));

// I-284: image artifacts stored without a thumbnail get theirs, a few each pass; counts out.
jobs.on(['GET', 'POST'], '/thumbnails', async (c) =>
	c.json(await backfillThumbnails(contextFor(SCHEDULE)))
);
