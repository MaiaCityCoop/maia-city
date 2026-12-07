import { defineConfig } from '@neon/config/v1';

/**
 * Neon services for Maia City. Two cloud environments, one Neon branch each:
 *   live  → the account system + production data   (git: live, https://maia.city)
 *   next  → staging, stable data                      (git: next, https://next.maia.city)
 * Everything else (local dev, sessions, CI) runs on PGlite.
 *
 * Accounts (Better Auth + passkeys) exist only on live; next trusts live's JWTs
 * and keeps only its own roles and data.
 */
export default defineConfig({
	preview: {
		realtime: true
	},
	functions: {
		api: {
			name: 'Maia City API',
			// Our own bundle (bun run build:fn): unminified with source maps, and the exact
			// file CI's smoke test loads. Run build:fn before neon deploy.
			source: './dist/fn',
			bundler: 'none',
			env: {
				// Only the account system (live, the default branch) needs it.
				BETTER_AUTH_SECRET: { value: process.env.BETTER_AUTH_SECRET, required: 'default-branch' },
				NEON_REALTIME_SECRET: { value: process.env.NEON_REALTIME_SECRET, required: true },
				// avenMAIA's attested model (I-29): live only.
				REDPILL_API_KEY: { value: process.env.REDPILL_API_KEY, required: 'default-branch' },
				// The deployed commit, reported by /health (I-9).
				MAIA_COMMIT: { value: process.env.MAIA_COMMIT, required: true }
			}
		}
	},
	buckets: {
		data: { access: 'private' }
	},
	branch: (branch) => {
		if (branch.isDefault) return {};
		if (!branch.exists) return { ttl: '7d' };
		return {};
	}
});
