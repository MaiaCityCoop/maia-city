import { Hono } from 'hono';
import type { AppEnv } from '../identity';
import { runOp } from '../ops';

export const members = new Hono<AppEnv>()
	.get('/', async (c) => c.json(await runOp('members.list', {}, c.get('user'))))
	.patch('/:id', async (c) => {
		const { role } = (await c.req.json().catch(() => ({}))) as { role?: unknown };
		return c.json(await runOp('members.set_role', { id: c.req.param('id'), role }, c.get('user')));
	})
	.delete('/:id', async (c) =>
		c.json(await runOp('members.remove', { id: c.req.param('id') }, c.get('user')))
	);
