// G (I-426) Only the public internet is reached, by every service that dials a link a person
// gave. Server-side request forgery is a city-wide risk, so this gate is global: it was guarded
// only inside G-205 (artifact ingest), which runs only for the intents that reference it. Each
// private, loopback, link-local and metadata address is refused, directly, written as IPv4 inside
// IPv6, behind a redirect, and through a name that resolves to one; every service declared public
// dials through the check, and the address checked is the one dialled. Nothing leaves the machine.
import { expect, test } from 'bun:test';

// api/config reads these on import; nothing here connects to them.
process.env.API_URL ??= 'http://localhost:0';
process.env.DATABASE_URL ??= 'postgresql://localhost/none';

test('the real GET reaches only the public internet', async () => {
	const { guardedGet } = await import('../api/extract/net');
	const { isPublic } = await import('../api/services');
	for (const ip of [
		'127.0.0.1',
		'10.1.2.3',
		'172.20.0.1',
		'192.168.1.1',
		'169.254.169.254',
		'::1',
		'::',
		'fd00::1',
		'fe80::1',
		'::ffff:10.0.0.1'
	])
		expect(isPublic(ip)).toBe(false);
	for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700::1111']) expect(isPublic(ip)).toBe(true);
	await expect(guardedGet('http://169.254.169.254/latest/meta-data')).rejects.toThrow('not_public');
	await expect(guardedGet('http://[::1]:8787/health')).rejects.toThrow('not_public');
	await expect(guardedGet('ftp://example.com/x')).rejects.toThrow('not_http');
});

// I-307: an IPv4 address inside IPv6, as `new URL` writes it (::ffff:a9fe:a9fe), is the IPv4
// address it reaches. Each is refused directly and behind a redirect, by every 'public' service.
const SMUGGLED = [
	'http://[::ffff:127.0.0.1]/',
	'http://[::ffff:169.254.169.254]/latest/meta-data',
	'http://[::ffff:10.0.0.1]/',
	'http://[::127.0.0.1]/',
	'http://[64:ff9b::a9fe:a9fe]/',
	'http://[2002:a9fe:a9fe::1]/'
];

test('an IPv4 address carried in IPv6 is refused, directly and behind a redirect', async () => {
	const { guardedGet } = await import('../api/extract/net');
	const { isPublic } = await import('../api/services');
	let refused = 0;
	for (const link of SMUGGLED) {
		expect(isPublic(new URL(link).hostname)).toBe(false);
		if (
			await guardedGet(link).then(
				() => false,
				(e) => /not_public/.test(e.message)
			)
		)
			refused++;
	}
	expect(refused).toBe(SMUGGLED.length);
	// A public-looking site that redirects to one: the redirect is dialled through the same check.
	const real = globalThis.fetch;
	const asked: string[] = [];
	globalThis.fetch = (async (u: URL | string) => {
		asked.push(String(u));
		const to = SMUGGLED[asked.length - 1] ?? SMUGGLED[0];
		return new Response(null, { status: 302, headers: { location: to } });
	}) as typeof fetch;
	try {
		for (const _ of SMUGGLED)
			await expect(guardedGet('http://redirects.invalid/')).rejects.toThrow('not_public');
	} finally {
		globalThis.fetch = real;
	}
	expect(asked.every((u) => u.startsWith('http://redirects.invalid/'))).toBe(true);
});

test('every public service dials through the check, and the address checked is the one dialled', async () => {
	const { SERVICES, egress } = await import('../api/services/transport');
	const open = Object.entries(SERVICES).filter(([, s]) => s.hosts === 'public');
	expect(open.map(([n]) => n).sort()).toEqual(['polarFiles', 'web']);
	const { createServer } = await import('node:http');
	let reached = 0;
	const server = createServer((_, res) => (reached++, res.end('inside')));
	await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
	const { port } = server.address() as { port: number };
	try {
		for (const [name] of open) {
			for (const link of SMUGGLED)
				await expect(egress(name as never, link)).rejects.toThrow('not_public');
			// A name that resolves to a private address is refused in the dial's own lookup.
			await expect(egress(name as never, `http://localhost:${port}/`)).rejects.toThrow(
				'not_public'
			);
		}
	} finally {
		server.close();
	}
	expect(reached).toBe(0);
});
