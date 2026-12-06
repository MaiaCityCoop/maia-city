import { PUBLIC_API_URL } from '$app/env/public';
import { createAuthClient } from 'better-auth/client';
import { passkeyClient } from '@better-auth/passkey/client';

export const API_URL = PUBLIC_API_URL.replace(/\/$/, '');

/**
 * Cookie jar for the cross-site API: Better Auth's cookies travel in
 * `x-auth-cookies` / `x-auth-set-cookies` headers (see api/cookie-relay.ts),
 * because browsers block third-party cookies.
 */
const JAR_KEY = `maia-auth:${API_URL}`;
type Jar = Record<string, string>;
type RelayedCookie = { name: string; value: string; delete: boolean };

function readJar(): Jar {
	try {
		return JSON.parse(localStorage.getItem(JAR_KEY) ?? '{}');
	} catch {
		return {};
	}
}

function cookieHeader(): string {
	return Object.entries(readJar())
		.map(([k, v]) => `${k}=${v}`)
		.join('; ');
}

function absorb(res: Response) {
	const raw = res.headers.get('x-auth-set-cookies');
	if (!raw) return;
	const jar = readJar();
	for (const c of JSON.parse(raw) as RelayedCookie[]) {
		if (c.delete) delete jar[c.name];
		else jar[c.name] = c.value;
	}
	localStorage.setItem(JAR_KEY, JSON.stringify(jar));
}

export function clearSession() {
	localStorage.removeItem(JAR_KEY);
}

/** fetch() against the API, carrying the relayed auth cookies. */
export async function api(path: string, init: RequestInit = {}): Promise<Response> {
	const headers = new Headers(init.headers);
	const cookies = cookieHeader();
	if (cookies) headers.set('x-auth-cookies', cookies);
	const res = await fetch(`${API_URL}${path}`, { ...init, headers, credentials: 'omit' });
	absorb(res);
	return res;
}

export async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
	const headers = new Headers(init.headers);
	if (init.body && typeof init.body === 'string') headers.set('content-type', 'application/json');
	const res = await api(path, { ...init, headers });
	if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path} → ${res.status}`);
	return res.json() as Promise<T>;
}

export const authClient = createAuthClient({
	baseURL: `${API_URL}/api/auth`,
	plugins: [passkeyClient()],
	fetchOptions: {
		credentials: 'omit',
		customFetchImpl: (input, init) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
			return api(url.slice(API_URL.length), init);
		}
	}
});

export type Me = { id: string; name: string; role: 'admin' | 'traveler' };
