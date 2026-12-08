// I-93: the app a visitor downloads only gets smaller. Builds the client as CI builds it and sums
// its JavaScript gzipped (level 9), in bytes. 153641 on 2026-12-08. Prints the total; the rule is
// <= 153641 and the ratchet tightens it with every saving.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { BUILD_ENV } from '../../scripts/ci-lanes';

const build = Bun.spawnSync(['bun', 'run', 'build'], {
	env: { ...process.env, ...BUILD_ENV },
	stdout: 'pipe',
	stderr: 'pipe'
});
if (build.exitCode !== 0) throw new Error(`build failed: ${build.stderr.toString().slice(-2000)}`);

const walk = (dir: string): string[] =>
	readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
const js = walk('build').filter((f) => f.endsWith('.js'));
const bytes = js.reduce((n, f) => n + gzipSync(readFileSync(f), { level: 9 }).length, 0);
console.error(`${js.length} files`);
console.log(bytes);
