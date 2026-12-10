// I-183 (rule 5 of I-175): layers import only downward. The API (api) is the lowest layer: it may not
// import the UI (src), the agent mods (mods) or the operator scripts (scripts), which all build on it.
// Counts every import (static, dynamic or type) in api of a file under src, mods or scripts. Move the
// shared code into api and let the higher layer import it from there. A ratchet: it only falls.
import { dirname, join, normalize } from 'node:path';
import { files, report, text } from './lib';

const SPEC =
	/\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm;
const HIGHER = ['src/', 'mods/', 'scripts/'];

const found: string[] = [];
for (const path of files('api')) {
	if (!/\.(ts|js)$/.test(path) || path.endsWith('.test.ts')) continue;
	text(path)
		.split('\n')
		.forEach((line, i) => {
			for (const m of line.matchAll(SPEC)) {
				const spec = m[1] ?? m[2] ?? m[3];
				const to = spec.startsWith('$lib')
					? 'src/lib'
					: spec.startsWith('.')
						? normalize(join(dirname(path), spec)).replaceAll('\\', '/')
						: '';
				if (!HIGHER.some((h) => to.startsWith(h))) continue;
				found.push(
					`${path}:${i + 1} imports ${to} from a higher layer: move the shared code into api and import it from there (I-183).`
				);
			}
		});
}
report(found);
