import { defineConfig } from '@playwright/test';

// Runs against an already-running app + API (local: npm run dev + npm run dev:api).
export default defineConfig({
	testDir: 'e2e',
	timeout: 90_000,
	workers: 1,
	use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173' }
});
