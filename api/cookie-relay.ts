/**
 * The app (GitHub Pages) and the API (Neon Function) live on different sites,
 * so browsers drop the API's cookies as third-party. This relays Better Auth's
 * cookies through headers instead:
 *   request  `x-auth-cookies: a=1; b=2`        → `Cookie: a=1; b=2`
 *   response `Set-Cookie: ...` (many)           → `x-auth-set-cookies: [{name,value,delete}]`
 * Only Better Auth cookies pass in either direction.
 */
const AUTH_COOKIE = /^(__Secure-)?better-auth[.-]/;

/** Headers with relayed auth cookies moved into `Cookie`. Never touches the body. */
export function relayHeaders(source: Headers): Headers {
	const headers = new Headers(source);
	const relayed = headers.get('x-auth-cookies');
	headers.delete('x-auth-cookies');
	if (!relayed) return headers;
	const cookies = relayed
		.split(';')
		.map((c) => c.trim())
		.filter((c) => AUTH_COOKIE.test(c.split('=')[0] ?? ''));
	if (cookies.length) headers.set('cookie', cookies.join('; '));
	return headers;
}

/** A request for Better Auth's handler (takes over the original body). */
export function relayRequest(req: Request): Request {
	return new Request(req, { headers: relayHeaders(req.headers) });
}

export type RelayedCookie = { name: string; value: string; delete: boolean };

export function relayResponse(res: Response): Response {
	const setCookies = res.headers.getSetCookie();
	if (!setCookies.length) return res;
	const out: RelayedCookie[] = [];
	for (const line of setCookies) {
		const [pair, ...attrs] = line.split(';').map((p) => p.trim());
		const eq = pair.indexOf('=');
		const name = pair.slice(0, eq);
		if (!AUTH_COOKIE.test(name)) continue;
		const value = pair.slice(eq + 1); // keep encoded; sent back verbatim
		const maxAge = attrs.find((a) => a.toLowerCase().startsWith('max-age='));
		const expired = (maxAge && Number(maxAge.split('=')[1]) <= 0) || value === '';
		out.push({ name, value, delete: Boolean(expired) });
	}
	const headers = new Headers(res.headers);
	headers.delete('set-cookie');
	headers.set('x-auth-set-cookies', JSON.stringify(out));
	return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
