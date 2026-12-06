/**
 * One codebase, two modes:
 *  - account system (Neon branch "live", or AUTH_MODE=provider for local tests):
 *    owns accounts + passkeys (Better Auth) and issues short-lived JWTs.
 *  - environment (next, main, preview/*, localhost): no accounts of its own;
 *    trusts JWTs from the account system and keeps only its own roles + data.
 */
export const PAGES_ORIGIN = 'https://maiacitycoop.github.io';
/** The live API: https://<live branch id>-api<function host suffix>. */
export const LIVE_API_URL =
	'https://br-silent-hall-bh3dqkli-api.compute.c-10.eu-central-1.aws.neon.tech';
export const JWT_AUDIENCE = 'maia-city';

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/;

function required(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`Missing required env var ${name}`);
	return value;
}

function apiUrl(): string {
	if (process.env.API_URL) return process.env.API_URL;
	return `https://${required('NEON_BRANCH_ID')}-api${required('NEON_FUNCTION_HOST_SUFFIX')}`;
}

const env = process.env.NEON_BRANCH ?? 'localhost';
const self = apiUrl();
const isAccountSystem = process.env.AUTH_MODE === 'provider' || env === 'live';
const isLocal = env === 'localhost';

export const config = {
	/** Environment name = Neon branch name (live, next, main, preview/…, localhost). */
	env,
	apiUrl: self,
	isAccountSystem,
	/** Where accounts live. Everyone verifies JWTs against its JWKS. */
	authUrl: isAccountSystem ? self : (process.env.AUTH_URL ?? LIVE_API_URL),
	/** Browser origins allowed to call this API. Live also accepts localhost, for the dev hand-off. */
	isAllowedOrigin: (origin: string) =>
		origin === (process.env.APP_ORIGIN ?? PAGES_ORIGIN) ||
		origin === PAGES_ORIGIN ||
		((isLocal || isAccountSystem) && LOCAL_ORIGIN.test(origin)),
	/** Passkeys are bound to the page's site: GitHub Pages, or localhost in local tests. */
	passkeyOrigin: process.env.APP_ORIGIN ?? PAGES_ORIGIN,
	rpID: process.env.RP_ID ?? new URL(process.env.APP_ORIGIN ?? PAGES_ORIGIN).hostname,
	databaseUrl: required('DATABASE_URL'),
	realtimeSecret: required('NEON_REALTIME_SECRET'),
	bucket: 'uploads'
};

export const isLocalOrigin = (origin: string) => LOCAL_ORIGIN.test(origin);
