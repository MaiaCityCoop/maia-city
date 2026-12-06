import { defineConfig } from '@playwright/test';

/**
 * Two environments on the localhost Neon branch:
 *  - "live" (local stand-in): account system API :8788 + app :5174 (passkeys)
 *  - "localhost": environment API :8787 + app :5173, signing in via the hand-off
 */
const LIVE_API = 'http://localhost:8788';

const api = (port: number, env: Record<string, string>) => ({
	command: `npx tsx --env-file=.env.local api/dev.ts`,
	url: `http://localhost:${port}/health`,
	reuseExistingServer: false,
	env: { PORT: String(port), API_URL: `http://localhost:${port}`, ...env }
});
// Static builds (npm run build:e2e): Vite mode files .env.e2e-* override .env.local.
const app = (port: number, dir: string) => ({
	command: `npx tsx e2e/serve.ts ${dir} ${port}`,
	url: `http://localhost:${port}`,
	reuseExistingServer: false
});

export default defineConfig({
	testDir: 'e2e',
	timeout: 120_000,
	workers: 1,
	webServer: [
		api(8788, { AUTH_MODE: 'provider', APP_ORIGIN: 'http://localhost:5174', RP_ID: 'localhost' }),
		api(8787, { AUTH_URL: LIVE_API }),
		app(5174, '.e2e/live'),
		app(5173, '.e2e/local')
	]
});
