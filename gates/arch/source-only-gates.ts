// I-93: a gate should run what it guards, not only match its text. Counts gate test files that
// never import the app (api, scripts, src, mods, db), never start it and never spawn a process:
// they can only read source. 10 on 2026-12-08. Prints the count; the rule is <= 10 and the
// ratchet tightens it as they become behaviour tests.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const RUNS =
	/from '\.\.\/(\.\.\/)?(api|scripts|src|mods|db)|import\('\.\.\/(\.\.\/)?(api|scripts|src|mods)|spawn|fetch\(|startLocal/;
const walk = (dir: string): string[] =>
	readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? walk(p) : [p];
	});
const only = walk('gates')
	.filter((f) => f.endsWith('.test.ts'))
	.filter((f) => !RUNS.test(readFileSync(f, 'utf8')));
for (const f of only) console.error(f);
console.log(only.length);
