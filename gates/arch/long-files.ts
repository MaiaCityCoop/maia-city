// I-93: files stay small enough to read. Counts source files (.ts, .tsx, .svelte) over 400 lines
// in api, src, scripts, e2e and mods. 10 on 2026-12-08. Prints the count; the rule is <= 10 and
// the ratchet tightens it as files are split. I-282: a folder that is not there (mods, since the
// maia mod was deleted) counts nothing instead of failing the measure.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MAX_LINES = 400;
const walk = (dir: string): string[] =>
	readdirSync(dir).flatMap((f) => {
		if (f === 'node_modules' || f.startsWith('.')) return [];
		const p = join(dir, f);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});

const long = ['api', 'src', 'scripts', 'e2e', 'mods']
	.filter((d) => existsSync(d))
	.flatMap(walk)
	.filter((f) => /\.(ts|tsx|svelte)$/.test(f))
	.map((f) => ({ f, lines: readFileSync(f, 'utf8').split('\n').length - 1 }))
	.filter((x) => x.lines > MAX_LINES);
for (const x of long) console.error(`${x.f}: ${x.lines} lines`);
console.log(long.length);
