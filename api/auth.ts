// The account system. Only instantiated where config.isAccountSystem (Neon branch "live").
import { betterAuth } from 'better-auth';
import { jwt } from 'better-auth/plugins';
import { passkey } from '@better-auth/passkey';
import { config, JWT_AUDIENCE } from './config';
import { apiKey } from '@better-auth/api-key';
import { getAdapters } from './adapters';
import { handoff } from './handoff';

export type Role = 'admin' | 'traveler';
export const AGENT_KEY_PREFIX = 'mc_';

function displayName(raw: string | null | undefined): string {
	const name = (raw ?? '')
		.replace(/[\u0000-\u001f]/g, '')
		.trim()
		.slice(0, 40);
	return name || 'Traveler';
}

/** A live account's global role: the default in every environment. */
export async function accountRole(userId: string): Promise<Role> {
	const { rows } = await getAdapters().db.pool.query<{ role: Role }>(
		'SELECT role FROM account_role WHERE user_id = $1',
		[userId]
	);
	return rows[0]?.role ?? 'traveler';
}

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret) throw new Error('Missing required env var BETTER_AUTH_SECRET');

export const auth = betterAuth({
	appName: 'Maia City',
	baseURL: config.apiUrl,
	basePath: '/api/auth',
	secret,
	database: getAdapters().db.pool,
	trustedOrigins: (request) => {
		const origin = request?.headers.get('origin');
		return [
			...config.passkeyOrigins,
			...(origin && config.isAllowedOrigin(origin) ? [origin] : [])
		];
	},
	emailAndPassword: { enabled: false },
	rateLimit: { enabled: true, storage: 'database', window: 60, max: 60 },
	plugins: [
		passkey({
			rpID: config.rpID,
			rpName: 'Maia City',
			origin: config.passkeyOrigins,
			registration: {
				requireSession: false,
				resolveUser: ({ context }) => ({ id: crypto.randomUUID(), name: displayName(context) }),
				afterVerification: async ({ ctx, user }) => {
					const existing = await ctx.context.internalAdapter.findUserById(user.id);
					if (existing) return { userId: existing.id };
					const created = await ctx.context.internalAdapter.createUser(
						{ name: user.name, email: `${user.id}@passkey.invalid`, emailVerified: false },
						{ method: 'passkey' }
					);
					return { userId: created.id };
				}
			}
		}),
		jwt({
			jwt: {
				issuer: config.apiUrl,
				audience: JWT_AUDIENCE,
				expirationTime: '15m',
				definePayload: async ({ user }) => ({ name: user.name, role: await accountRole(user.id) })
			}
		}),
		handoff(),
		// Agent keys: an agent (e.g. a Claude session's MCP client) acts as the account
		// that created the key, with that account's role in each environment.
		apiKey({ defaultPrefix: AGENT_KEY_PREFIX, rateLimit: { enabled: false } })
	]
});
