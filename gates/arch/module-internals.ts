// I-183 (rule 3 of I-175): a module is used through its index. Every folder under api is a module
// except the two layers, ops (one file per op group, listed by ops/index.ts) and routes (one file per
// door, mounted by api/index.ts). Counts imports (static, dynamic or type) of a module's other files
// from outside that module, in api, src, scripts and mods. Export what others need from the module's
// index.ts and import the folder. A ratchet: it only falls, as modules get their index.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const walk = (dir: string): string[] => {
	try {
		return readdirSync(dir).flatMap((f) => {
			if (f === 'node_modules' || f.startsWith('.')) return [];
			const p = join(dir, f);
			return statSync(p).isDirectory() ? walk(p) : [p];
		});
	} catch {
		return []; // a folder this checkout does not have imports nothing
	}
};

const SPEC =
	/\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm;
const LAYERS = new Set(['ops', 'routes']);
/** The module (folder under api) a path is inside of, and the rest of its path. */
const inModule = (path: string) => {
	const m = /^api\/([^/]+)\/(.+)$/.exec(path);
	return m && !LAYERS.has(m[1]) ? { name: m[1], rest: m[2] } : null;
};

let count = 0;
for (const f of ['api', 'src', 'scripts', 'mods'].flatMap(walk)) {
	const path = f.replaceAll('\\', '/');
	if (!/\.(ts|js|svelte)$/.test(path) || path.endsWith('.test.ts')) continue;
	const own = inModule(path)?.name;
	readFileSync(f, 'utf8')
		.split('\n')
		.forEach((line, i) => {
			for (const m of line.matchAll(SPEC)) {
				const spec = m[1] ?? m[2] ?? m[3];
				if (!spec.startsWith('.')) continue;
				const to = inModule(normalize(join(dirname(path), spec)).replaceAll('\\', '/'));
				if (!to || to.name === own || /^index(\.ts)?$/.test(to.rest)) continue;
				count++;
				console.error(
					`${path}:${i + 1} reaches into api/${to.name}/${to.rest}: export it from api/${to.name}/index.ts and import the module (I-183).`
				);
			}
		});
}
console.log(count);
