// I-90: gates, test and e2e are typechecked, and their errors only fall. On 2026-12-08 tsc found
// 33 in them (api's strict options); nothing had checked them. Only files git tracks count: the
// gates workspace also holds sources written from live, which are not this repository's code
// (counting them gave 64 on PR #233). Prints the count; the rule is <= 33 and the ratchet
// tightens it with every fix.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const tracked = Bun.spawnSync(['git', 'ls-files', 'gates', 'test', 'e2e'])
	.stdout.toString()
	.split('\n')
	.filter((f) => f.endsWith('.ts'));
// Inside node_modules, so tsc finds the bun and node types as it does from the repository root.
mkdirSync('node_modules/.cache', { recursive: true });
const dir = mkdtempSync(join('node_modules/.cache', 'maia-tsc-'));
const config = join(dir, 'tsconfig.json');
writeFileSync(
	config,
	JSON.stringify({ extends: resolve('api/tsconfig.json'), files: tracked.map((f) => resolve(f)) })
);
const p = Bun.spawnSync(['bunx', 'tsc', '-p', config, '--pretty', 'false']);
rmSync(dir, { recursive: true, force: true });
const out = p.stdout.toString() + p.stderr.toString();
const errors = out.split('\n').filter((l) => /error TS\d+/.test(l));
for (const e of errors) console.error(e);
if (p.exitCode !== 0 && !errors.length) throw new Error(`tsc failed without errors: ${out}`);
console.log(errors.length);
