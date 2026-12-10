// I-178 (rule 23 of I-175): no code is built from text at run time. Counts eval(...),
// new Function(...), Function(...) called as a constructor, setTimeout/setInterval given a string,
// and node:vm's runIn*Context/Script in api, src, scripts, mods and db. Must be 0: write the code,
// or look the behaviour up in a table of functions.
import { files, report, text } from './lib';

const RULES: [string, RegExp][] = [
	['eval()', /(?<![\w.$])eval\s*\(/],
	['new Function()', /\bnew\s+Function\s*\(|(?<![\w.$])Function\s*\(\s*['"`]/],
	['a timer given a string', /\b(?:setTimeout|setInterval)\s*\(\s*['"`]/],
	['node:vm', /\bfrom\s+['"](?:node:)?vm['"]|\brunIn(?:New|This)?Context\s*\(|\bnew\s+Script\s*\(/]
];

const found: string[] = [];
for (const path of files('api', 'src', 'scripts', 'mods', 'db')) {
	if (!/\.(ts|svelte|js|mjs)$/.test(path) || path.endsWith('.test.ts')) continue;
	text(path)
		.split('\n')
		.forEach((line, i) => {
			const t = line.trim();
			if (t.startsWith('//') || t.startsWith('*')) return;
			for (const [what, re] of RULES)
				if (re.test(t)) {
					found.push(
						`${path}:${i + 1} ${what} runs text as code: call a function instead (rule 23, I-175).`
					);
				}
		});
}
report(found);
