// I-93: a gate should run what it guards, not only match its text. Counts gate test files that
// never import the app (api, scripts, src, mods, db), never start it and never spawn a process:
// they can only read source. Only files git tracks count: the gates workspace also holds sources
// written from live. 10 on 2026-12-08. Prints the count; the rule is <= 10 and the ratchet
// tightens it as they become behaviour tests. I-343: a file that starts the app through the one
// local fixture (test/helpers/local.ts useLocal, or brain.ts on top of it) runs it too.
import { readFileSync } from 'node:fs';

const RUNS =
	/from '\.\.\/(\.\.\/)?(api|scripts|src|mods|db|test\/helpers\/(local|brain)')|import\('\.\.\/(\.\.\/)?(api|scripts|src|mods)|spawn|fetch\(|startLocal/;
const only = Bun.spawnSync(['git', 'ls-files', 'gates'])
	.stdout.toString()
	.split('\n')
	.filter((f) => f.endsWith('.test.ts'))
	.filter((f) => !RUNS.test(readFileSync(f, 'utf8')));
for (const f of only) console.error(f);
console.log(only.length);
