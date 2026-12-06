import { defineConfig } from '@neon/config/v1';

/**
 * Neon services for Maia City. One Neon branch per environment, named like the git branch:
 *   live       → the account system + production data   (git: live, https://maia.city)
 *   next       → staging, stable seed data               (git: next, https://next.maia.city)
 *   main       → integration, seed data                  (git: main, https://next.maia.city/main/)
 *   preview/pr-N → one per pull request, from main       (https://next.maia.city/pr-N/)
 *   localhost  → local dev
 *
 * Accounts (Better Auth + passkeys) exist only on live; every other environment
 * trusts live's JWTs and keeps only its own roles and data.
 */
export default defineConfig({
	preview: {
		realtime: true
	},
	functions: {
		api: {
			name: 'Maia City API',
			source: './api/index.ts',
			env: {
				// Only the account system (live, the default branch) needs it.
				BETTER_AUTH_SECRET: { value: process.env.BETTER_AUTH_SECRET, required: 'default-branch' },
				NEON_REALTIME_SECRET: { value: process.env.NEON_REALTIME_SECRET, required: true }
			}
		}
	},
	buckets: {
		uploads: { access: 'private' }
	},
	branch: (branch) => {
		if (branch.isDefault) return {};
		if (!branch.exists) return { ttl: '7d' };
		return {};
	}
});
