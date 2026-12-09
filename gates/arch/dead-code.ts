// I-208 (dead code, families 1 and 2 of the verification ladder): code nothing reaches is code
// someone still reads, updates and trusts. Counts, in api, src, scripts and mods:
//   - an export whose name appears in no other file and nowhere else in its own file;
//   - a source file whose path or name no other file (code, package.json, configs, workflows) names.
// Not counted: SvelteKit's route files (+page, +layout, +server and their exports), and an export
// whose doc comment begins with "kept:" and says why (a name a pinned gate version imports).
// Delete what is dead instead. Must be 0.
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
		return []; // a folder this checkout does not have holds nothing dead
	}
};
const read = (f: string) => {
	try {
		return statSync(f).isFile() ? readFileSync(f, 'utf8') : '';
	} catch {
		return ''; // an optional config this checkout does not have names nothing
	}
};

const code = ['api', 'src', 'scripts', 'mods', 'gates', 'test', 'e2e', 'db']
	.flatMap(walk)
	.map((f) => f.replaceAll('\\', '/'))
	.filter((f) => /\.(ts|tsx|svelte|js|json)$/.test(f));
const config = ['package.json', 'svelte.config.js', 'vite.config.ts', 'playwright.config.ts']
	.concat(walk('.github').map((f) => f.replaceAll('\\', '/')))
	.filter((f) => read(f));
const text = new Map([...code, ...config].map((f) => [f, read(f)]));
const elsewhere = (f: string, re: RegExp) => [...text].some(([g, t]) => g !== f && re.test(t));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sources = code.filter(
	(f) =>
		/^(api|src|scripts|mods)\//.test(f) &&
		/\.(ts|tsx|svelte)$/.test(f) &&
		!/\.(test|d)\.tsx?$/.test(f) &&
		!/\/\+[\w.@-]+$/.test(f) &&
		!/^src\/(app|hooks\.[\w]+)\./.test(f)
);

let count = 0;
for (const f of sources) {
	const src = text.get(f) ?? '';
	const stem = f.replace(/\.(ts|tsx|svelte)$/, '').replace(/\/index$/, '');
	const base = stem.split('/').pop() ?? stem;
	const named = new RegExp(`['"\`/]${esc(base)}(\\.(ts|tsx|svelte|js))?['"\`]|${esc(stem)}`);
	if (!elsewhere(f, named)) {
		count++;
		console.error(`${f} is reached from nowhere: delete it, or import or run it (I-208).`);
		continue;
	}
	for (const m of src.matchAll(
		/(\/\*\*(?:(?!\*\/)[^])*\*\/\s*)?^export (?:async )?(?:function|const|let|class|type|interface|enum) (\w+)/gm
	)) {
		if (m[1]?.includes('kept:')) continue;
		const name = m[2];
		const word = new RegExp(`\\b${esc(name)}\\b`, 'g');
		if (elsewhere(f, new RegExp(`\\b${esc(name)}\\b`)) || (src.match(word)?.length ?? 0) > 1)
			continue;
		count++;
		console.error(
			`${f}:${src.slice(0, m.index).split('\n').length + (m[1]?.split('\n').length ?? 1) - 1} exports ${name}, which nothing uses: delete it, or say why in a "kept:" doc comment (I-208).`
		);
	}
}
console.log(count);
