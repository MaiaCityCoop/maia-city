// I-169: the one way an adapter reads a link. A pasted URL is fetched by our server, so it may
// only reach the public internet: http(s), every address the host resolves to public, each
// redirect checked again, 10 s and 5 MB at most. Tests install a fake (setGet), so no test
// touches the network.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { egress } from '../services/transport';

export type Fetched = { status: number; url: string; contentType: string; bytes: Uint8Array };
export type Get = (url: string, headers?: Record<string, string>) => Promise<Fetched>;

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const USER_AGENT = 'MaiaCityBot/1.0 (+https://maia.city)';

/** A refusal or failure reading a link; the op reports its message. */
export class NetError extends Error {}

const v4 = (ip: string) => ip.split('.').map(Number);

/** True for an address that is not on the public internet (RFC 1918, loopback, link-local, ...). */
export function isPrivate(ip: string): boolean {
	const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
	if (mapped) return isPrivate(mapped);
	if (isIP(ip) === 4) {
		const [a, b] = v4(ip);
		return (
			a === 0 ||
			a === 10 ||
			a === 127 ||
			a >= 224 ||
			(a === 100 && b >= 64 && b <= 127) ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			(a === 192 && b === 0) ||
			(a === 198 && (b === 18 || b === 19))
		);
	}
	const low = ip.toLowerCase();
	return (
		low === '::' || low === '::1' || /^f[cd]/.test(low) || /^fe[89ab]/.test(low) || /^ff/.test(low)
	);
}

async function assertPublic(url: URL) {
	if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new NetError('not_http');
	if (url.username || url.password) throw new NetError('not_public: credentials in the link');
	const host = url.hostname.replace(/^\[|\]$/g, '');
	const found = isIP(host)
		? [{ address: host }]
		: await lookup(host, { all: true }).catch(() => {
				throw new NetError('unreachable: the host is not found');
			});
	const addresses = found.map((a) => a.address);
	if (!addresses.length || addresses.some(isPrivate)) throw new NetError('not_public');
}

async function readCapped(res: Response): Promise<Uint8Array> {
	const reader = res.body?.getReader();
	if (!reader) return new Uint8Array();
	const parts: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > MAX_BYTES) {
			await reader.cancel();
			throw new NetError('too_large');
		}
		parts.push(value);
	}
	const out = new Uint8Array(size);
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
}

/** The real GET: public addresses only, redirects followed by hand so each is checked. */
export const guardedGet: Get = async (address, headers = {}) => {
	let url = new URL(address);
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		await assertPublic(url);
		const res = await egress('web', url, {
			redirect: 'manual',
			signal: AbortSignal.timeout(TIMEOUT_MS),
			headers: { 'user-agent': USER_AGENT, 'accept-language': 'en', ...headers }
		}).catch(() => {
			throw new NetError('unreachable: no answer from the site');
		});
		const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
		if (!next) {
			const contentType = res.headers.get('content-type') ?? 'application/octet-stream';
			return { status: res.status, url: url.href, contentType, bytes: await readCapped(res) };
		}
		await res.body?.cancel();
		url = new URL(next, url);
	}
	throw new NetError('too_many_redirects');
};

let installed: Get | null = null;

/** Tests (and only tests) install a GET. */
export function setGet(g: Get | null) {
	installed = g;
}

export const getGet = (): Get => installed ?? guardedGet;

export const textOf = (f: Fetched) => new TextDecoder().decode(f.bytes);
