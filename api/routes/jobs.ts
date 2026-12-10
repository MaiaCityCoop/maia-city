// I-101: scheduled jobs. Neon's schedule trigger (neon.ts) calls these every 4 hours. Each runs
// only what is due, takes no input and returns counts only, so a call from anyone else can do no
// more than the schedule itself would: it needs no secret.
import { Hono } from 'hono';
import type { User } from '../identity';
import { contextFor } from '../ops';
import { upkeep } from '../ops/brain-upkeep';
import { reconcile as billingReconcile } from '../ops/billing-events';
import { reconcile } from '../ops/content-publish';
import { run as runActors } from '../ops/actors';
import { refreshOpen } from '../ops/github-events';
import { reconcileLive } from '../ops/reconcile-live';
import { logRun } from '../ops/job-runs';
import { backfillThumbnails } from '../ops/thumbnails';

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

jobs.on(['GET', 'POST'], '/brain-upkeep', async (c) => c.json(await upkeep(contextFor(SCHEDULE))));

// I-128: posts Zernio holds are read back, in case a webhook was missed; counts out.
jobs.on(['GET', 'POST'], '/content-reconcile', async (c) =>
	c.json(await reconcile(contextFor(SCHEDULE)))
);

// I-220: every open PR's state read again, in case a GitHub delivery was lost; called by the
// reconcile pass each run. Counts out.
jobs.on(['GET', 'POST'], '/pr-facts', async (c) => c.json(await refreshOpen(contextFor(SCHEDULE))));

// I-261: the actor engine's pass, every minute: due messages are handled within a time budget, then
// the one outbox (I-249) sends what waits; counts out.
jobs.on(['GET', 'POST'], '/actors', async (c) =>
	c.json(await runActors(contextFor(SCHEDULE), { budgetMs: 30_000 }))
);

// I-252: the healing pass, from live: re-runs, cancels and starts what the pipeline misses; counts out.
jobs.on(['GET', 'POST'], '/reconcile', async (c) =>
	c.json(await reconcileLive(contextFor(SCHEDULE)))
);

// I-134: citizenship read back from Polar, in case a webhook was missed (next only); counts out.
jobs.on(['GET', 'POST'], '/billing-reconcile', async (c) =>
	c.json(await billingReconcile(contextFor(SCHEDULE), new Date(), { hourly: true }))
);

// I-284: image artifacts stored without a thumbnail get theirs, a few each pass; counts out.
jobs.on(['GET', 'POST'], '/thumbnails', async (c) =>
	c.json(await backfillThumbnails(contextFor(SCHEDULE)))
);
