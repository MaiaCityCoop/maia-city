// G (I-401) Fail closed: Polar names its server and organisation; the embedder is configured
// explicitly. Found 2026-12-10 (I-382's audit): with a Polar key but no POLAR_SERVER the client
// went to the sandbox, and with no POLAR_ORGANIZATION_ID it listed and deleted webhooks across
// whatever the key could see; and the brain's embedder was configured by importing
// api/ops/brain-recall.ts, borrowing avenMAIA's RedPill key when BRAIN_EMBED_KEY was missing.
// Now a deployed process with a Polar key refuses to start unless both are set, and live must say
// production (next and previews sandbox); off PGlite a Polar client is never made on a guessed
// server; and the brain's embedder is made where it is used, from one key per environment: the
// deployed function's RedPill key, PGlite's BRAIN_EMBED_KEY only. Each case boots in its own process.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** A complete live environment with Polar, made up: nothing here reaches a network. */
const LIVE = {
	NEON_BRANCH: 'live',
	API_URL: 'https://fail-closed.invalid',
	DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/db',
	NEON_REALTIME_SECRET: `nrt_live_1${'A'.repeat(43)}`,
	BETTER_AUTH_SECRET: 'fail-closed-gate-secret-made-up-for-this-test-and-never-used-elsewhere',
	ZERNIO_API_KEY: 'zernio-made-up',
	POSTMARK_SERVER_TOKEN: 'postmark-made-up',
	POLAR_API_KEY: 'polar-made-up',
	POLAR_SERVER: 'production',
	POLAR_ORGANIZATION_ID: '00000000-0000-4000-8000-000000000001'
};
const NEXT = {
	...LIVE,
	NEON_BRANCH: 'next',
	ZERNIO_API_KEY: undefined,
	POSTMARK_SERVER_TOKEN: undefined,
	POLAR_SERVER: 'sandbox'
};

/** Runs `code` as a module in a fresh Bun with only these variables; answers exit code and output. */
function run(env: Record<string, string | undefined>, code: string) {
	const clean = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined));
	const r = spawnSync('bun', ['-e', code], {
		cwd: root,
		encoding: 'utf8',
		env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '/tmp', ...clean },
		timeout: 60_000
	});
	return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

const BOOT = "await import('./api/fn.ts'); console.log('MARK:booted');";

test('live and next with Polar boot when they name its server and organisation', () => {
	for (const env of [LIVE, NEXT]) {
		const r = run(env, BOOT);
		expect(r.out).toContain('MARK:booted');
		expect(r.status).toBe(0);
	}
});

test('with a Polar key, a deployed process refuses to boot without its server or organisation', () => {
	for (const env of [LIVE, NEXT]) {
		for (const name of ['POLAR_SERVER', 'POLAR_ORGANIZATION_ID'] as const) {
			const r = run({ ...env, [name]: undefined }, BOOT);
			expect(r.status).not.toBe(0);
			expect(r.out).not.toContain('MARK:booted');
			expect(r.out).toContain(name);
		}
	}
});

test('live must name the production server, and no other environment may', () => {
	for (const [env, server] of [
		[LIVE, 'sandbox'],
		[LIVE, 'prod'],
		[NEXT, 'production']
	] as const) {
		const r = run({ ...env, POLAR_SERVER: server }, BOOT);
		expect(r.status).not.toBe(0);
		expect(r.out).not.toContain('MARK:booted');
		expect(r.out).toContain('POLAR_SERVER');
	}
});

test('without a Polar key there is no billing, and nothing to name', () => {
	const r = run(
		{
			...NEXT,
			POLAR_API_KEY: undefined,
			POLAR_SERVER: undefined,
			POLAR_ORGANIZATION_ID: undefined
		},
		BOOT
	);
	expect(r.out).toContain('MARK:booted');
	expect(r.status).toBe(0);
});

test('a Polar client is never made on a guessed server', () => {
	const r = run(
		{ ...NEXT, POLAR_SERVER: undefined },
		"const p = await import('./api/billing/polar.ts'); p.getPolar(); console.log('MARK:client');"
	);
	expect(r.status).not.toBe(0);
	expect(r.out).not.toContain('MARK:client');
	expect(r.out).toContain('POLAR_SERVER');
});

const EMBEDDER =
	"const r = await import('./api/ops/brain-recall.ts'); const e = await import('./api/brain/embed.ts'); console.log('MARK:' + (r.brainEmbedder()?.model ?? 'none') + ':' + ((await e.embedAll(['x'])) === null ? 'idle' : 'used'));";

test('the brain embedder is made where it is used, never by importing a module', async () => {
	const embed = await Bun.file(new URL('../api/brain/embed.ts', import.meta.url)).text();
	expect(embed).not.toMatch(/configureEmbedder|configured/);
	const recall = await Bun.file(new URL('../api/ops/brain-recall.ts', import.meta.url)).text();
	expect(recall).not.toMatch(/configureEmbedder/);
	// Importing brain-recall with a key installs nothing behind embed.ts's back.
	const r = run({ ...NEXT, REDPILL_API_KEY: 'redpill-made-up' }, EMBEDDER);
	expect(r.out).toContain('MARK:qwen/qwen3-embedding-8b@1024:idle');
	expect(r.status).toBe(0);
});

test('each environment embeds with its one key, never a fallback', () => {
	const cases = [
		// deployed: RedPill's key only; BRAIN_EMBED_KEY is PGlite's and never deployed
		[{ ...NEXT, BRAIN_EMBED_KEY: 'embed-made-up' }, 'none'],
		[{ ...NEXT, REDPILL_API_KEY: 'redpill-made-up' }, 'qwen/qwen3-embedding-8b@1024'],
		// PGlite: BRAIN_EMBED_KEY only; it never borrows avenMAIA's
		[{ MAIA_DB: 'pglite', API_URL: 'http://localhost:8787', REDPILL_API_KEY: 'r' }, 'none'],
		[
			{ MAIA_DB: 'pglite', API_URL: 'http://localhost:8787', BRAIN_EMBED_KEY: 'e' },
			'qwen/qwen3-embedding-8b@1024'
		]
	] as const;
	for (const [env, model] of cases) {
		const r = run(env, EMBEDDER);
		expect(r.out).toContain(`MARK:${model}:`);
		expect(r.status).toBe(0);
	}
});
