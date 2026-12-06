/**
 * Per-environment settings. A Neon branch maps 1:1 to a deploy target:
 *   localhost  → vite dev on http://localhost:5173
 *   next       → GitHub Pages /next/
 *   production → GitHub Pages root
 * Every value can be overridden by an env var of the same meaning.
 */
export const PAGES_ORIGIN = 'https://maiacitycoop.github.io';

type Target = { appOrigin: string; rpID: string };

const TARGETS: Record<string, Target> = {
	localhost: { appOrigin: 'http://localhost:5173', rpID: 'localhost' },
	next: { appOrigin: PAGES_ORIGIN, rpID: new URL(PAGES_ORIGIN).hostname },
	production: { appOrigin: PAGES_ORIGIN, rpID: new URL(PAGES_ORIGIN).hostname }
};

function required(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`Missing required env var ${name}`);
	return value;
}

function apiUrl(): string {
	if (process.env.API_URL) return process.env.API_URL;
	// Deployed Neon Function: https://<branch id>-api<host suffix>
	return `https://${required('NEON_BRANCH_ID')}-api${required('NEON_FUNCTION_HOST_SUFFIX')}`;
}

const branch = process.env.NEON_BRANCH ?? 'localhost';
const target = TARGETS[branch] ?? TARGETS.localhost;

export const config = {
	branch,
	apiUrl: apiUrl(),
	appOrigin: process.env.APP_ORIGIN ?? target.appOrigin,
	rpID: process.env.RP_ID ?? target.rpID,
	databaseUrl: required('DATABASE_URL'),
	authSecret: required('BETTER_AUTH_SECRET'),
	realtimeSecret: required('NEON_REALTIME_SECRET'),
	bucket: 'uploads'
};
