// I-185 (rule 50 of I-175, adapted): every op is exercised by a test. Our tests do not sit beside
// the code (gates/ and test/ run by hash and by bun test), so "colocated unit tests" becomes: every
// op of the registry, as its golden file in test/golden/surface/ops lists it, is named in quotes by a
// test under test/, gates/ or e2e/. An op no test runs is an op nobody knows still works. Must be 0.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (dir: string): string[] => {
	try {
		return readdirSync(dir).flatMap((f) => {
			if (f === 'node_modules' || f.startsWith('.') || f === 'golden') return [];
			const p = join(dir, f);
			return statSync(p).isDirectory() ? walk(p) : [p];
		});
	} catch {
		return []; // a folder this checkout does not have holds no tests
	}
};

const GOLDEN = 'test/golden/surface/ops';
const tests = ['test', 'gates', 'e2e']
	.flatMap(walk)
	.filter((f) => /\.(ts|tsx)$/.test(f) && !f.replaceAll('\\', '/').startsWith('gates/arch/'))
	.map((f) => readFileSync(f, 'utf8'))
	.join('\n');

let count = 0;
for (const file of readdirSync(GOLDEN).sort()) {
	if (!file.endsWith('.json')) continue;
	const op = file.slice(0, -'.json'.length);
	if (["'", '"', '`'].some((q) => tests.includes(`${q}${op}${q}`))) continue;
	count++;
	console.error(
		`${GOLDEN}/${file}:1 ${op} is run by no test: call it from a test under test/ or gates/ and check its answer (rule 50, I-175).`
	);
}
console.log(count);
