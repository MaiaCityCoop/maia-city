// I-101: scheduled jobs. Neon's schedule trigger (neon.ts) calls these every 4 hours. Each runs
// only what is due, takes no input and returns counts only, so a call from anyone else can do no
// more than the schedule itself would: it needs no secret.
import { Hono } from 'hono';
import type { User } from '../identity';
import { contextFor } from '../ops';
import { upkeep } from '../ops/brain-upkeep';

/** The schedule acts as no one: not an agent, not a person who could switch a paid job on. */
const SCHEDULE: User = {
	id: 'schedule',
	name: 'schedule',
	role: 'traveler',
	liveRole: 'traveler',
	agent: false
};

export const jobs = new Hono();

jobs.on(['GET', 'POST'], '/brain-upkeep', async (c) => c.json(await upkeep(contextFor(SCHEDULE))));
