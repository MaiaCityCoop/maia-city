// I-178 (rule 23 of I-175): no code is built from text at run time. Counts eval(...),
// new Function(...), Function(...) called as a constructor, setTimeout/setInterval given a string,
// and node:vm's runIn*Context/Script in api, src, scripts, mods and db. Must be 0: write the code,
// or look the behaviour up in a table of functions.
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
		return []; // a folder this checkout does not have runs nothing
	}
};

const RULES: [string, RegExp][] = [
	['eval()', /(?<![\w.$])eval\s*\(/],
	['new Function()', /\bnew\s+Function\s*\(|(?<![\w.$])Function\s*\(\s*['"`]/],
	['a timer given a string', /\b(?:setTimeout|setInterval)\s*\(\s*['"`]/],
	['node:vm', /\bfrom\s+['"](?:node:)?vm['"]|\brunIn(?:New|This)?Context\s*\(|\bnew\s+Script\s*\(/]
];

let count = 0;
for (const f of ['api', 'src', 'scripts', 'mods', 'db'].flatMap(walk)) {
	if (!/\.(ts|svelte|js|mjs)$/.test(f) || f.endsWith('.test.ts')) continue;
	readFileSync(f, 'utf8')
		.split('\n')
		.forEach((line, i) => {
			const t = line.trim();
			if (t.startsWith('//') || t.startsWith('*')) return;
			for (const [what, re] of RULES)
				if (re.test(t)) {
					count++;
					console.error(
						`${f}:${i + 1} ${what} runs text as code: call a function instead (rule 23, I-175).`
					);
				}
		});
}
console.log(count);
