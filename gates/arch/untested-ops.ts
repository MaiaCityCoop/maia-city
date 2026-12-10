// I-185 (rule 50 of I-175, adapted): every op is exercised by a test. Our tests do not sit beside
// the code (gates/ and test/ run by hash and by bun test), so "colocated unit tests" becomes: every
// op of the registry, as its golden file in test/golden/surface/ops lists it, is named in quotes by a
// test under test/, gates/ or e2e/. An op no test runs is an op nobody knows still works. Must be 0.
import { files, text } from './lib';

const GOLDEN = 'test/golden/surface/ops';
const tests = files('test', 'gates', 'e2e')
	.filter((f) => /\.(ts|tsx)$/.test(f) && !f.startsWith('gates/arch/'))
	.filter((f) => !f.split('/').includes('golden')) // the golden files are what is tested
	.map(text)
	.join('\n');

let count = 0;
for (const file of files(GOLDEN)
	.map((f) => f.slice(GOLDEN.length + 1))
	.filter((f) => /^[^/]+\.json$/.test(f))
	.sort()) {
	const op = file.slice(0, -'.json'.length);
	if (["'", '"', '`'].some((q) => tests.includes(`${q}${op}${q}`))) continue;
	count++;
	console.error(
		`${GOLDEN}/${file}:1 ${op} is run by no test: call it from a test under test/ or gates/ and check its answer (rule 50, I-175).`
	);
}
console.log(count);
