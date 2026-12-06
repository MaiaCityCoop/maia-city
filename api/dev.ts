// Local API on PGlite (local dev, cloud sessions, CI). Same Hono app as on Neon.
//   bun run dev:api                         → persistent DB in .pglite/, accounts from live (hand-off)
//   MAIA_DB_DIR=memory:// PORT=8788 bun …    → throwaway DB (tests)
import { startLocal } from './local';

const port = Number(process.env.PORT ?? 8787);
await startLocal({
	dataDir: process.env.MAIA_DB_DIR ?? '.pglite',
	apiUrl: `http://localhost:${port}`,
	filesDir: process.env.MAIA_FILES_DIR ?? '.local-files',
	log: (m) => console.log(`[db] ${m}`)
});
const { config } = await import('./config');
const { default: app } = await import('./index');
Bun.serve({ port, fetch: app.fetch, idleTimeout: 0 });
console.log(
	`API (${config.env}${config.isAccountSystem ? ', account system' : ''}) on http://localhost:${port}`
);
