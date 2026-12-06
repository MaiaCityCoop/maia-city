import { betterAuth } from 'better-auth';
import { passkey } from '@better-auth/passkey';
import { config } from './config';
import { pool } from './db';

export type Role = 'admin' | 'traveler';

function displayName(raw: string | null | undefined): string {
	const name = (raw ?? '')
		.replace(/[\u0000-\u001f]/g, '')
		.trim()
		.slice(0, 40);
	return name || 'Traveler';
}

export const auth = betterAuth({
	appName: 'Maia City',
	baseURL: config.apiUrl,
	basePath: '/api/auth',
	secret: config.authSecret,
	database: pool,
	trustedOrigins: [config.appOrigin],
	// Passkeys only: no passwords, no email flows.
	emailAndPassword: { enabled: false },
	user: {
		additionalFields: {
			// Set by the DB trigger (first user → admin). Never writable from the client.
			role: { type: 'string', required: false, input: false, defaultValue: 'traveler' }
		}
	},
	rateLimit: { enabled: true, storage: 'database', window: 60, max: 60 },
	plugins: [
		passkey({
			rpID: config.rpID,
			rpName: 'Maia City',
			origin: config.appOrigin,
			registration: {
				// Passkey-first sign-up: no account exists before the first passkey.
				requireSession: false,
				resolveUser: ({ context }) => ({
					id: crypto.randomUUID(),
					name: displayName(context)
				}),
				afterVerification: async ({ ctx, user }) => {
					const existing = await ctx.context.internalAdapter.findUserById(user.id);
					if (existing) return { userId: existing.id };
					const created = await ctx.context.internalAdapter.createUser(
						{
							name: user.name,
							email: `${user.id}@passkey.invalid`,
							emailVerified: false
						},
						{ method: 'passkey' }
					);
					return { userId: created.id };
				}
			}
		})
	]
});

export type Session = typeof auth.$Infer.Session;
