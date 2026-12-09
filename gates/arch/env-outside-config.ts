// I-179 (rule 21 of I-175): the environment is read in one place. Counts reads of process.env,
// Bun.env and import.meta.env in api and src outside api/config.ts (the one config module, with
// getters for secrets), src/env.ts (the build-time public variables) and the local entry points
// that set up a run (api/dev.ts, api/local.ts). Add a field or getter to api/config.ts and read
// config instead. Must be 0. Scripts and mods are command-line entry points with their own
// environment, and are not counted.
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
		return []; // a folder this checkout does not have reads nothing
	}
};

const ALLOWED = new Set(['api/config.ts', 'src/env.ts', 'api/dev.ts', 'api/local.ts']);
const READ = /\b(?:process\.env|Bun\.env|import\.meta\.env)\b/;

let count = 0;
for (const f of ['api', 'src'].flatMap(walk)) {
	const path = f.replaceAll('\\', '/');
	if (!/\.(ts|svelte)$/.test(path) || path.endsWith('.test.ts') || ALLOWED.has(path)) continue;
	readFileSync(f, 'utf8')
		.split('\n')
		.forEach((line, i) => {
			const t = line.trim();
			if (t.startsWith('//') || t.startsWith('*') || !READ.test(t)) return;
			count++;
			console.error(
				`${path}:${i + 1} reads the environment: add it to api/config.ts and read config instead (rule 21, I-175).`
			);
		});
}
console.log(count);
