// I-316: form controls whose font could fall under 16px, which makes iOS Safari zoom into them
// when focused and stay zoomed. Reads every style in src (Svelte <style> blocks and .css files) and
// lists each rule that targets an input, select or textarea (by element, or by a class written on
// one in the same file) and sets a font-size under 16px or resets the size with the `font`
// shorthand. The one global rule in +layout.svelte that inherits the font for buttons and fields is
// allowed: the 16px rule follows it. Run directly, it prints the findings and their count.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LAYOUT = 'src/routes/+layout.svelte';

const files = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
		const path = join(dir, e.name);
		if (e.isDirectory()) return files(path);
		return /\.(svelte|css)$/.test(e.name) ? [path] : [];
	});

const styles = (path: string, source: string) =>
	path.endsWith('.css')
		? source
		: [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

// Classes written on a form control in this file's markup.
export const fieldClasses = (source: string) => {
	const out = new Set<string>();
	for (const tag of source.matchAll(/<(?:input|select|textarea)\b[^>]*>/g))
		for (const m of tag[0].matchAll(/\bclass="([^"{}]*)"|\bclass:([\w-]+)/g))
			for (const c of (m[1] ?? m[2]).split(/\s+/).filter(Boolean)) out.add(c);
	return out;
};

// Is a font size at least 16px? px and rem (16px root) are judged; max(16px, ...) holds by itself;
// anything relative (em, %, smaller) could fall under it.
export const bigEnough = (value: string) => {
	const v = value.trim();
	if (/^max\(\s*16px\b/.test(v)) return true;
	const m = /^([\d.]+)(px|rem)$/.exec(v);
	if (!m) return false;
	return Number(m[1]) * (m[2] === 'rem' ? 16 : 1) >= 16;
};

const ELEMENT = /(?:^|[\s>+~(,])(input|select|textarea)\b/;

export function smallFields(root = 'src'): string[] {
	const found: string[] = [];
	for (const path of files(root)) {
		const source = readFileSync(path, 'utf8');
		const classes = fieldClasses(source);
		const css = styles(path, source).replace(/\/\*[\s\S]*?\*\//g, '');
		for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
			const selector = rule[1].trim();
			if (selector.startsWith('@')) continue;
			const targets = selector.split(',').some((part) => {
				const last =
					part
						.trim()
						.split(/[\s>+~]+/)
						.pop() ?? '';
				if (/::?placeholder/.test(last)) return false;
				return (
					ELEMENT.test(` ${last}`) ||
					[...last.matchAll(/\.([\w-]+)/g)].some((c) => classes.has(c[1]))
				);
			});
			if (!targets) continue;
			for (const decl of rule[2].split(';')) {
				const [prop, ...rest] = decl.split(':');
				const name = prop?.trim();
				const value = rest.join(':');
				const shorthand = name === 'font' && !(path === LAYOUT && selector.includes('button'));
				if (shorthand || (name === 'font-size' && !bigEnough(value)))
					found.push(`${path}: ${selector} { ${name}:${value} }`);
			}
		}
	}
	return found;
}

if (import.meta.main) {
	const found = smallFields();
	for (const f of found) console.error(f);
	console.log(found.length);
}
