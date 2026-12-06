import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { MiddlewareHandler } from 'hono';
import { config, JWT_AUDIENCE } from './config';
import { pool } from './db';

export type Role = 'admin' | 'traveler';
export type User = { id: string; name: string; role: Role; liveRole: Role };
export type AppEnv = { Variables: { user: User } };

const jwks = createRemoteJWKSet(new URL(`${config.authUrl}/api/auth/jwks`), {
	cacheMaxAge: 10 * 60_000
});

const asRole = (v: unknown): Role => (v === 'admin' ? 'admin' : 'traveler');

/**
 * Every environment: verify the live account's JWT, then resolve this
 * environment's role = local override ?? live role.
 */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
	const header = c.req.header('authorization') ?? '';
	const token = header.startsWith('Bearer ') ? header.slice(7) : null;
	if (!token) return c.json({ error: 'unauthorized' }, 401);
	let claims;
	try {
		({ payload: claims } = await jwtVerify(token, jwks, {
			issuer: config.authUrl,
			audience: JWT_AUDIENCE
		}));
	} catch {
		return c.json({ error: 'unauthorized' }, 401);
	}
	const id = String(claims.sub);
	const name = String(claims.name ?? 'Traveler').slice(0, 40);
	// In the account system the live role is read fresh; elsewhere it comes from the token.
	const liveRole = config.isAccountSystem
		? asRole(
				(await pool.query('SELECT role FROM account_role WHERE user_id = $1', [id])).rows[0]?.role
			)
		: asRole(claims.role);

	const { rows } = await pool.query<{ role: Role | null }>(
		`INSERT INTO member (user_id, name, live_role) VALUES ($1, $2, $3)
		 ON CONFLICT (user_id) DO UPDATE SET name = excluded.name, live_role = excluded.live_role, last_seen = now()
		 RETURNING role`,
		[id, name, liveRole]
	);
	// On live the account's role is authoritative; elsewhere a local override wins.
	const role = config.isAccountSystem ? liveRole : (rows[0]?.role ?? liveRole);
	c.set('user', { id, name, liveRole, role });
	await next();
};
