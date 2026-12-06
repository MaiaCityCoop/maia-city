import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { MiddlewareHandler } from 'hono';
import { config, JWT_AUDIENCE } from './config';
import { getAdapters } from './adapters';

export type Role = 'admin' | 'traveler';
export type User = { id: string; name: string; role: Role; liveRole: Role; agent: boolean };
export type AppEnv = { Variables: { user: User } };

const jwks = createRemoteJWKSet(new URL(`${config.authUrl}/api/auth/jwks`), {
	cacheMaxAge: 10 * 60_000
});
const asRole = (v: unknown): Role => (v === 'admin' ? 'admin' : 'traveler');

/** Browser sessions: live's JWT for the app (audience maia-city). */
export const resolveUser = (authorization: string | undefined) =>
	resolve(authorization, JWT_AUDIENCE);

/** Agents: live's OAuth access token, bound to this environment's MCP URL. */
export const resolveAgent = (authorization: string | undefined) =>
	resolve(authorization, config.mcpUrl);

async function resolve(authorization: string | undefined, audience: string): Promise<User | null> {
	const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
	if (!token) return null;
	let claims;
	try {
		({ payload: claims } = await jwtVerify(token, jwks, { issuer: config.authUrl, audience }));
	} catch {
		return null;
	}
	const id = String(claims.sub);
	const name = String(claims.name ?? 'Traveler').slice(0, 40);
	const { db } = getAdapters();
	// In the account system the live role is read fresh; elsewhere it comes from the token.
	const liveRole = config.isAccountSystem
		? asRole(
				(
					await db.query<{ role: string }>('SELECT role FROM account_role WHERE user_id = $1', [id])
				)[0]?.role
			)
		: asRole(claims.role);
	const rows = await db.query<{ role: Role | null }>(
		`INSERT INTO member (user_id, name, live_role) VALUES ($1, $2, $3)
		 ON CONFLICT (user_id) DO UPDATE SET name = excluded.name, live_role = excluded.live_role, last_seen = now()
		 RETURNING role`,
		[id, name, liveRole]
	);
	// On live the account's role is authoritative; elsewhere a local override wins.
	const role = config.isAccountSystem ? liveRole : (rows[0]?.role ?? liveRole);
	return { id, name, liveRole, role, agent: claims.agent === true };
}

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
	const user = await resolveUser(c.req.header('authorization'));
	if (!user) return c.json({ error: 'unauthorized' }, 401);
	c.set('user', user);
	await next();
};
