// The API has one door and one context: every entry (op, webhook, job) runs through runOp with a
// declared principal; every port to a third party is on the op context, fully typed; rows are read
// with one helper. Counts, in api (tests left out):
// - op contexts built outside api/ops/index.ts (contextFor( elsewhere);
// - principals written by hand (`: User = {`);
// - module-level port singletons (`let installed`);
// - optional methods on the Forge port;
// - one-row reads followed by a hand-written 404;
// - dates converted by hand (instanceof Date).
// Prints the sum. Target 0.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const files = execFileSync('git', ['ls-files', 'api'], { encoding: 'utf8' })
	.split('\n')
	.filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
const read = (f: string) => {
	try {
		return readFileSync(f, 'utf8');
	} catch {
		return ''; // listed but not in this checkout
	}
};
let total = 0;
for (const f of files) {
	const t = read(f);
	const forge =
		f === 'api/forge.ts' ? (/export type Forge = \{([\s\S]*?)\n\};/.exec(t)?.[1] ?? '') : '';
	const c = {
		contexts: f === 'api/ops/index.ts' ? 0 : (t.match(/\bcontextFor\(/g) ?? []).length,
		principals: (t.match(/:\s*User\s*=\s*\{/g) ?? []).length,
		singletons: (t.match(/^let installed\b/gm) ?? []).length,
		optionalPorts: (forge.match(/^\s*\w+\?\s*[:(]/gm) ?? []).length,
		handMade404: (
			t.match(/const \[\w+\] = await [\s\S]{0,400}?\n\s*if \(!\w+\) throw new OpError\(404/g) ?? []
		).length,
		dates: (t.match(/\binstanceof Date\b/g) ?? []).length
	};
	const n = Object.values(c).reduce((a, b) => a + b, 0);
	if (n) console.error(`${f}: ${JSON.stringify(c)}`);
	total += n;
}
console.log(total);
