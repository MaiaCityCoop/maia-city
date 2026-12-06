import { Hono } from 'hono';
import { config } from '../config';
import { pool } from '../db';
import type { AppEnv, Role } from '../identity';

/**
 * Roles per environment. In live this edits the account's global role (the
 * default everywhere); elsewhere it sets an override for this environment only.
 */
export const members = new Hono<AppEnv>()
	.use('*', async (c, next) =>
		c.get('user').role === 'admin' ? next() : c.json({ error: 'forbidden' }, 403)
	)
	.get('/', async (c) => {
		const { rows } = await pool.query(
			`SELECT user_id AS id, name, live_role, role AS override,
			        coalesce(role, live_role) AS role, last_seen
			   FROM member ORDER BY last_seen DESC LIMIT 200`
		);
		return c.json({ env: config.env, isAccountSystem: config.isAccountSystem, members: rows });
	})
	.patch('/:id', async (c) => {
		const id = c.req.param('id');
		if (id === c.get('user').id) return c.json({ error: 'cannot_change_own_role' }, 400);
		const { role } = await c.req.json<{ role: Role | null }>().catch(() => ({ role: undefined }));
		if (role !== null && role !== 'admin' && role !== 'traveler')
			return c.json({ error: 'bad_role' }, 400);
		if (config.isAccountSystem) {
			if (!role) return c.json({ error: 'live_role_required' }, 400);
			await pool.query('UPDATE account_role SET role = $2 WHERE user_id = $1', [id, role]);
			await pool.query('UPDATE member SET live_role = $2, role = NULL WHERE user_id = $1', [
				id,
				role
			]);
		} else {
			await pool.query('UPDATE member SET role = $2 WHERE user_id = $1', [id, role]);
		}
		return c.json({ ok: true });
	});
