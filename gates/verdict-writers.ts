// G-4 Verdicts have one writer. A metric gate source: prints how many places other than
// api/judge.ts write to the verdict or baseline tables. The rule is == 0.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOTS = ['api', 'src', 'scripts', 'db/seed.sql'];
const ALLOWED = new Set(['api/judge.ts']);
const WRITE = new RegExp(
	`(?:${['INSERT INTO', 'UPDATE', 'DELETE FROM'].join('|')})\\s+(?:verdict|baseline)\\b`,
	'gi'
);

function files(path: string): string[] {
	if (!statSync(path, { throwIfNoEntry: false })) return [];
	if (statSync(path).isFile()) return [path];
	return readdirSync(path).flatMap((f) => (f === 'node_modules' ? [] : files(join(path, f))));
}

let writers = 0;
for (const f of ROOTS.flatMap(files)) {
	if (ALLOWED.has(f) || !/\.(ts|js|svelte|sql)$/.test(f)) continue;
	const hits = readFileSync(f, 'utf8').match(WRITE);
	if (hits) {
		writers += hits.length;
		console.error(`${f}: ${hits.length}`);
	}
}
console.log(writers);
