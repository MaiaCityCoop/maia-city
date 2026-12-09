// I-178 (rule 22 of I-175): no unsanitized HTML reaches the page. Counts, in src and static:
//   - {@html ...} anywhere but src/lib/Markdown.svelte (the one renderer, src/lib/markdown.ts,
//     shows raw HTML as text and keeps only http(s) links), unless its file draws one of our own
//     assets imported with ?url (a file we ship, such as the privacy policy or the landing scene);
//   - innerHTML, outerHTML, insertAdjacentHTML and document.write, which bypass Svelte entirely.
// Must be 0. Every violation is printed with its file and line.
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
		return []; // a folder this checkout does not have renders nothing
	}
};

const RENDERER = 'src/lib/Markdown.svelte';
const OWN_ASSET = /import\s+\w+\s+from\s+'[^']+\.(?:svg|html)\?url'/;
const RAW_DOM =
	/\.(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(|\bdocument\.write(?:ln)?\s*\(/;

let count = 0;
const flag = (f: string, line: number, what: string) => {
	count++;
	console.error(`${f}:${line} ${what} (rule 22, I-175).`);
};
for (const f of ['src', 'static'].flatMap(walk)) {
	if (!/\.(ts|svelte|js|html)$/.test(f) || f.endsWith('.test.ts')) continue;
	const src = readFileSync(f, 'utf8');
	const ownAsset = OWN_ASSET.test(src);
	src.split('\n').forEach((text, i) => {
		if (text.includes('{@html') && f.replaceAll('\\', '/') !== RENDERER && !ownAsset)
			flag(f, i + 1, '{@html} renders unsanitized text: render it with <Markdown text={...} />');
		if (RAW_DOM.test(text))
			flag(f, i + 1, 'raw DOM HTML write: let Svelte render it, or use <Markdown text={...} />');
	});
}
console.log(count);
