import {
	PUBLIC_API_URL,
	PUBLIC_AUTH_URL,
	PUBLIC_ENV_NAME,
	PUBLIC_LIVE_APP_URL,
	PUBLIC_SIGNIN
} from '$app/env/public';
import { createAuthClient } from 'better-auth/client';
import { passkeyClient } from '@better-auth/passkey/client';
import { oauthProviderClient } from '@better-auth/oauth-provider/client';

const trim = (u: string) => u.replace(/\/$/, '');
export const API_URL = trim(PUBLIC_API_URL);
export const AUTH_URL = trim(PUBLIC_AUTH_URL);
export const ENV_NAME = PUBLIC_ENV_NAME;
export const SIGNIN = PUBLIC_SIGNIN === 'handoff' ? 'handoff' : 'passkey';

/**
 * One account system (live) for every environment. Its session cookies travel
 * in headers (see api/cookie-relay.ts). The jar is keyed by the account
 * system's URL, and every environment on GitHub Pages shares one origin, so
 * signing in once signs you in everywhere.
 */
const JAR_KEY = `maia-auth:${AUTH_URL}`;
type Jar = Record<string, string>;

function readJar(): Jar {
	try {
		return JSON.parse(localStorage.getItem(JAR_KEY) ?? '{}');
	} catch {
		return {};
	}
}

function absorb(res: Response) {
	const raw = res.headers.get('x-auth-set-cookies');
	if (!raw) return;
	const jar = readJar();
	for (const c of JSON.parse(raw) as { name: string; value: string; delete: boolean }[]) {
		if (c.delete) delete jar[c.name];
		else jar[c.name] = c.value;
	}
	localStorage.setItem(JAR_KEY, JSON.stringify(jar));
}

/** fetch() against the account system, carrying the relayed session cookies. */
async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
	const headers = new Headers(init.headers);
	const cookies = Object.entries(readJar())
		.map(([k, v]) => `${k}=${v}`)
		.join('; ');
	if (cookies) headers.set('x-auth-cookies', cookies);
	const res = await fetch(`${AUTH_URL}${path}`, { ...init, headers, credentials: 'omit' });
	absorb(res);
	return res;
}

export const authClient = createAuthClient({
	baseURL: `${AUTH_URL}/api/auth`,
	// oauthProviderClient: on /login/ and /consent/ it attaches the signed OAuth request to calls.
	plugins: [passkeyClient(), oauthProviderClient()],
	fetchOptions: {
		credentials: 'omit',
		customFetchImpl: (input, init) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
			return authFetch(url.slice(AUTH_URL.length), init);
		}
	}
});

/** Short-lived JWT from the account system, proving who you are to any environment. */
let cached: { token: string; exp: number } | null = null;
async function token(): Promise<string | null> {
	if (cached && cached.exp - 60 > Date.now() / 1000) return cached.token;
	const res = await authFetch('/api/auth/token');
	if (!res.ok) return null;
	const { token } = (await res.json()) as { token: string };
	cached = { token, exp: JSON.parse(atob(token.split('.')[1])).exp };
	return token;
}

export function clearSession() {
	cached = null;
	localStorage.removeItem(JAR_KEY);
}

/** fetch() against this environment's API, with the live account's JWT. */
export async function api(path: string, init: RequestInit = {}): Promise<Response> {
	const headers = new Headers(init.headers);
	const t = await token();
	if (t) headers.set('authorization', `Bearer ${t}`);
	return fetch(`${API_URL}${path}`, { ...init, headers, credentials: 'omit' });
}

export async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
	const headers = new Headers(init.headers);
	if (typeof init.body === 'string') headers.set('content-type', 'application/json');
	const res = await api(path, { ...init, headers });
	if (!res.ok) {
		const body = (await res.json().catch(() => ({}))) as { error?: string };
		throw new ApiError(
			`${init.method ?? 'GET'} ${path} → ${res.status}`,
			res.status,
			body.error ?? ''
		);
	}
	return res.json() as Promise<T>;
}

/** A failed API call: the message stays `METHOD path → status`; `code` is the op's error code. */
export class ApiError extends Error {
	constructor(
		message: string,
		public status: number,
		public code: string
	) {
		super(message);
	}
}

// --- Local dev hand-off: localhost borrows a live session -------------------

/** On localhost: go sign in on the live site, which sends you back here. */
export function startHandoff() {
	const target = new URL(PUBLIC_LIVE_APP_URL);
	target.searchParams.set('handoff', location.origin);
	location.href = target.href;
}

/** On the live site: create a one-time code for a localhost origin and go there. */
export async function completeHandoff(returnTo: string) {
	const res = await authFetch('/api/auth/handoff/create', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ returnTo })
	});
	if (!res.ok) throw new Error(`Hand-off refused (${res.status})`);
	location.href = ((await res.json()) as { url: string }).url;
}

/** On localhost: redeem the code from the URL fragment for a live session. */
export async function redeemHandoff(): Promise<boolean> {
	const code = new URLSearchParams(location.hash.slice(1)).get('handoff');
	if (!code) return false;
	history.replaceState(null, '', location.pathname + location.search);
	const res = await authFetch('/api/auth/handoff/redeem', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ code })
	});
	return res.ok;
}

export type Role = 'admin' | 'traveler';
export type Me = { id: string; name: string; role: Role; liveRole: Role; env: string };
