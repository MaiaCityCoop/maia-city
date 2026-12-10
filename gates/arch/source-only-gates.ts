// I-93: a gate should run what it guards, not only match its text. Counts gate test files that
// never import the app (api, scripts, src, mods, db), never start it (startLocal, or the one
// fixture useLocal / startTestLocal, I-347) and never spawn a process:
// they can only read source. Only files git tracks count: the gates workspace also holds sources
// written from live. 10 on 2026-12-08. Prints the count; the rule is <= 10 and the ratchet
// tightens it as they become behaviour tests.
// I-426: what runs nothing does not count as running. Line comments and type-only imports are
// read away first: `import type { X } from '../api/x'` (or a comment naming one) loads no app
// code. The test helpers (useBrain and the like) start the app, so importing them runs it.
import { readFileSync } from 'node:fs';

const RUNS =
	/from '\.\.\/(\.\.\/)?(api|scripts|src|mods|db|test\/helpers)|import\('\.\.\/(\.\.\/)?(api|scripts|src|mods)|spawn|fetch\(|startLocal|useLocal\(|startTestLocal\(/;
/** The text without line comments and type-only imports, which load nothing. */
const code = (src: string) =>
	src.replace(/^\s*\/\/.*$/gm, '').replace(/^\s*import\s+type\s[^;]*;/gm, '');
const only = Bun.spawnSync(['git', 'ls-files', 'gates'])
	.stdout.toString()
	.split('\n')
	.filter((f) => f.endsWith('.test.ts'))
	.filter((f) => !RUNS.test(code(readFileSync(f, 'utf8'))));
for (const f of only) console.error(f);
console.log(only.length);
