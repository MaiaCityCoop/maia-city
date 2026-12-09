// I-186 (mutation testing, family 3 of the verification ladder): a measure is only trusted once a
// test has planted the violation it names and seen it counted. Counts measures in gates/arch (a
// file that prints its count with console.log) that no test file proves: none in test/ or gates/
// names gates/arch and the measure, and no test imports the app module the measure wraps (as
// first-load wraps scripts/first-load). Helpers that export functions (frontend-files) are not
// measures.
// Write the fixture in a test/*.test.ts that runs the measure on a throwaway tree. Must be 0.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (dir: string): string[] => {
	try {
		return readdirSync(dir).flatMap((f) => {
			if (f === 'node_modules' || f.startsWith('.')) return [];
			const p = join(dir, f);
			return statSync(p).isDirectory() ? walk(p) : [p];
		});
	} catch {
		return []; // a checkout without this folder holds no test
	}
};

const all = ['test', 'gates']
	.flatMap(walk)
	.filter((f) => f.endsWith('.test.ts'))
	.map((f) => readFileSync(f, 'utf8'));
const tests = all.filter((src) => src.includes('gates/arch'));
/** The app modules a measure imports (../../scripts/x and the like): proved where they live. */
const wrapped = (src: string) =>
	[...src.matchAll(/from '(?:\.\.\/)+((?:api|scripts|src|mods)\/[\w./-]+)'/g)].map((m) => m[1]);

let measures: string[] = [];
try {
	measures = readdirSync('gates/arch').filter((f) => f.endsWith('.ts'));
} catch {
	measures = []; // no measures, nothing to prove
}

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
