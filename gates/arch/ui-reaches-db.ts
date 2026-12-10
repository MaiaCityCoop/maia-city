// I-183 (rule 2 of I-175): the UI never reaches the database. Counts imports (static, dynamic or type)
// in src of anything under api or db and of a database driver. The UI reads and writes only through
// the ops (/api/op) and its live queries (src/lib/live). Ask an op for the data instead. Must be 0.
import { files, text } from './lib';
import { dirname, join, normalize } from 'node:path';

const SPEC =
	/\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm;
const DRIVERS =
	/^(?:pg|postgres|@electric-sql\/pglite|@neondatabase\/serverless|drizzle-orm|kysely)(?:\/|$)/;

let count = 0;
for (const f of files('src')) {
	const path = f.replaceAll('\\', '/');
	if (!/\.(ts|js|svelte)$/.test(path) || path.endsWith('.test.ts')) continue;
	text(f)
		.split('\n')
		.forEach((line, i) => {
			for (const m of line.matchAll(SPEC)) {
				const spec = m[1] ?? m[2] ?? m[3];
				const to = spec.startsWith('.')
					? normalize(join(dirname(path), spec)).replaceAll('\\', '/')
					: spec;
				if (!to.startsWith('api/') && !to.startsWith('db/') && !DRIVERS.test(to)) continue;
				count++;
				console.error(
					`${path}:${i + 1} imports ${to}: the UI reaches data only through an op (/api/op) or src/lib/live (I-183).`
				);
			}
		});
}
console.log(count);
