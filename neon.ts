import { defineConfig } from '@neon/config/v1';

/**
 * Neon services for Maia City. One Neon branch per environment:
 *   localhost  → local dev        (git: any feature branch)
 *   next       → GitHub Pages /next (git: next)
 *   production → GitHub Pages root  (git: prod)
 *
 * Auth is self-managed Better Auth (passkeys) inside the `api` function,
 * because Managed Neon Auth does not expose the passkey plugin.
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
				BETTER_AUTH_SECRET: { value: process.env.BETTER_AUTH_SECRET, required: true },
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
