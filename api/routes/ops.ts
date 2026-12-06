// The browser's one door to the ops registry: POST /api/op/<name> with the input as JSON.
import { Hono } from 'hono';
import type { AppEnv } from '../identity';
import { runOp } from '../ops';

export const opRoutes = new Hono<AppEnv>().post('/:name', async (c) =>
	c.json(await runOp(c.req.param('name'), await c.req.json().catch(() => ({})), c.get('user')))
);
