// The account system. Only instantiated where config.isAccountSystem (Neon branch "live").
import { betterAuth } from 'better-auth';
import { emailOTP, jwt } from 'better-auth/plugins';
import { passkey } from '@better-auth/passkey';
import { mcp } from '@better-auth/mcp';
import { APIError } from 'better-auth/api';
import { config, JWT_AUDIENCE, LOCAL_API_URL, NEXT_API_URL } from './config';
import { getAdapters } from './adapters';
import { handoff } from './handoff';
import { emailClaims, sendCode } from './onboarding/account';
import { requiredCredential } from './services';

export type Role = 'admin' | 'traveler';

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

/**
 * I-236: a person may delete their own account, but never the last admin: the city would be left
 * with nobody to sign a release. account_role goes with the user (ON DELETE CASCADE).
 */
export async function refuseLastAdmin(user: { id: string }): Promise<void> {
	if ((await accountRole(user.id)) !== 'admin') return;
	const { rows } = await getAdapters().db.pool.query<{ n: number }>(
		"SELECT count(*)::int AS n FROM account_role WHERE role = 'admin' AND user_id <> $1",
		[user.id]
	);
	if (!rows[0]?.n)
		throw new APIError('BAD_REQUEST', {
			message: 'You are the last admin. Make someone else an admin first.'
		});
}

/** Every environment's MCP that live issues agent tokens for (the token audience). */
const MCP_RESOURCES = [...new Set([config.mcpUrl, `${NEXT_API_URL}/mcp`, `${LOCAL_API_URL}/mcp`])];

const secret = requiredCredential('auth');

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
	// I-236: the profile page. Deleting needs a session younger than a day (Better Auth's freshAge).
	user: { deleteUser: { enabled: true, beforeDelete: refuseLastAdmin } },
	// I-236: a name typed on the profile page is cleaned like a new account's.
	databaseHooks: {
		user: {
			update: {
				before: async (user) => ({
					data: 'name' in user ? { ...user, name: displayName(user.name) } : user
				})
			}
		}
	},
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
		// I-146 level 2: the passkey user adds an email on the same account by a code round trip
		// (request-email-change, then change-email). No sign-in or sign-up by email.
		emailOTP({
			sendVerificationOTP: sendCode,
			changeEmail: { enabled: true },
			disableSignUp: true,
			storeOTP: 'hashed'
		}),
		jwt({
			jwt: {
				issuer: config.apiUrl,
				audience: JWT_AUDIENCE,
				expirationTime: '15m',
				definePayload: async ({ user }) => ({
					name: user.name,
					role: await accountRole(user.id),
					...emailClaims(user)
				})
			}
		}),
		handoff(),
		// Agents (e.g. Claude) sign in with OAuth: the user approves with their passkey on
		// maia.city, and the agent gets a short-lived token for one environment's MCP.
		mcp({
			resource: config.mcpUrl,
			resources: MCP_RESOURCES,
			clientRegistrationDefaultResources: MCP_RESOURCES,
			clientRegistrationAllowedResources: MCP_RESOURCES,
			loginPage: `${config.appOrigin}/login/`,
			consentPage: `${config.appOrigin}/consent/`,
			// MCP clients register themselves (RFC 7591); they get nothing until a user consents.
			allowDynamicClientRegistration: true,
			allowUnauthenticatedClientRegistration: true,
			// CLI agents (Claude Code, Cursor) register a loopback callback without saying they
			// are native apps; treat those as native, keep web clients strict.
			clientRegistrationDefaultApplicationType: 'infer',
			// Every environment reads name and live role from the token, like a browser JWT.
			customAccessTokenClaims: async ({ user }) =>
				user ? { name: user.name, role: await accountRole(user.id), agent: true } : {}
		})
	]
});
