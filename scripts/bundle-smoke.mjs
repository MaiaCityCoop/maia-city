// Bundles api/ like Neon Functions do (esbuild, ESM, Node 24) and loads it in Node,
// as the account system (live) and as an environment (next). Catches load-time crashes
// that typecheck and Bun-based tests can't see. Run: bun run test:bundle
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = join(mkdtempSync(join(tmpdir(), 'maia-bundle-')), 'index.mjs');
execFileSync(
	'bunx',
	[
		'esbuild',
		'api/index.ts',
		'--bundle',
		'--platform=node',
		'--format=esm',
		'--target=node24',
		'--minify',
		`--outfile=${out}`,
		'--external:pg-native',
		'--log-level=error',
		'--banner:js=import{createRequire}from"module";const require=createRequire(import.meta.url);'
	],
	{ stdio: 'inherit' }
);

for (const env of ['next', 'live']) {
	const code = `const m = await import(${JSON.stringify(out)}); if (typeof m.default?.fetch !== 'function') throw new Error('no fetch export');`;
	execFileSync('node', ['--input-type=module', '-e', code], {
		stdio: 'inherit',
		env: {
			...process.env,
			NEON_BRANCH: env,
			API_URL: 'https://bundle-smoke.invalid',
			DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/db',
			NEON_REALTIME_SECRET:
				process.env.SMOKE_REALTIME_SECRET ??
				'nrt_live_1AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
			BETTER_AUTH_SECRET: 'bundle-smoke-secret-0123456789abcdef0123456789'
		}
	});
	console.log(`bundle loads as ${env}`);
}
