// I-186 (mutation testing, family 3 of the verification ladder): a measure is only trusted once a
// test has planted the violation it names and seen it counted. Counts measures in gates/arch (a
// file that prints its count with console.log) that no test file proves: none in test/ or gates/
// names gates/arch and the measure, and no test imports the app module the measure wraps (as
// first-load wraps scripts/first-load). Helpers that export functions (frontend-files) are not
// measures.
// Only files git tracks count. Write the fixture in a test/*.test.ts that runs the measure on a
// throwaway tree. Must be 0.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Only files git tracks count: the gates workspace also holds sources written from live. */
const tracked = Bun.spawnSync(['git', 'ls-files', 'gates', 'test'])
	.stdout.toString()
	.split('\n')
	.filter(Boolean);

const all = tracked.filter((f) => f.endsWith('.test.ts')).map((f) => readFileSync(f, 'utf8'));
const tests = all.filter((src) => src.includes('gates/arch'));
/** The app modules a measure imports (../../scripts/x and the like): proved where they live. */
const wrapped = (src: string) =>
	[...src.matchAll(/from '(?:\.\.\/)+((?:api|scripts|src|mods)\/[\w./-]+)'/g)].map((m) => m[1]);

const measures = tracked
	.filter((f) => /^gates\/arch\/[^/]+\.ts$/.test(f))
	.map((f) => f.slice('gates/arch/'.length));

let count = 0;
for (const f of measures) {
	const src = readFileSync(join('gates/arch', f), 'utf8');
	if (!src.includes('console.log(') || /^export (const|function)/m.test(src)) continue;
	const name = f.slice(0, -3);
	const named = new RegExp(`['"\`/]${name.replace(/[-]/g, '\\-')}(\\.ts)?['"\`]`);
	if (tests.some((t) => named.test(t))) continue;
	if (wrapped(src).some((m) => all.some((t) => t.includes(`${m}'`)))) continue;
	count++;
	console.error(
		`gates/arch/${f} is not proved: add a test that plants the violation it counts on a throwaway tree and expects the count to rise (I-186).`
	);
}
console.log(count);
