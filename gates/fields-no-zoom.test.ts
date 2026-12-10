// I-316: a text field never zooms the page on iOS. iOS Safari zooms into a focused field whose
// text is under 16px and does not zoom back, which pushed the bottom bar (back, the nav pill) off
// screen. One global rule in +layout.svelte sets every input, select and textarea to 16px or more;
// no component rule sets a field's font smaller, nor resets it with the `font` shorthand (which
// would undo the global size). Pinch-zoom stays possible.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LAYOUT = 'src/routes/+layout.svelte';
const GLOBAL_RULE = ':global(input, select, textarea) {\n\t\tfont-size: max(16px, 1em);';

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
const fieldClasses = (source: string) => {
	const out = new Set<string>();
	for (const tag of source.matchAll(/<(?:input|select|textarea)\b[^>]*>/g))
		for (const m of tag[0].matchAll(/\bclass="([^"{}]*)"|\bclass:([\w-]+)/g))
			for (const c of (m[1] ?? m[2]).split(/\s+/).filter(Boolean)) out.add(c);
	return out;
};

// Is a font size at least 16px? px and rem (16px root) are judged; max(16px, ...) holds by itself;
// anything relative (em, %, smaller) could fall under it.
const bigEnough = (value: string) => {
	const v = value.trim();
	if (/^max\(\s*16px\b/.test(v)) return true;
	const m = /^([\d.]+)(px|rem)$/.exec(v);
	if (!m) return false;
	return Number(m[1]) * (m[2] === 'rem' ? 16 : 1) >= 16;
};

const ELEMENT = /(?:^|[\s>+~(,])(input|select|textarea)\b/;

function smallFields(): string[] {
	const found: string[] = [];
	for (const path of files('src')) {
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

test('every field is 16px or more: one global rule, no component sets it smaller', () => {
	const layout = readFileSync(LAYOUT, 'utf8');
	expect(layout).toContain(GLOBAL_RULE);
	// the global rule comes after the one that inherits the font, so it wins
	expect(layout.indexOf(GLOBAL_RULE)).toBeGreaterThan(
		layout.indexOf(':global(button, input, select, textarea) {\n\t\tfont: inherit;')
	);
	expect(smallFields()).toEqual([]);
});

test('the counter sees a small field and a reset font', () => {
	expect(bigEnough('15px')).toBe(false);
	expect(bigEnough('0.8rem')).toBe(false);
	expect(bigEnough('1em')).toBe(false);
	expect(bigEnough('18px')).toBe(true);
	expect(bigEnough('1rem')).toBe(true);
	expect(bigEnough(' max(16px, 1em)')).toBe(true);
	expect(
		fieldClasses('<input class="a b" /><textarea class:c={x}></textarea><div class="d">')
	).toEqual(new Set(['a', 'b', 'c']));
});

test('pinch-zoom stays and the browser test focuses a field on a phone', () => {
	const viewport = readFileSync('src/app.html', 'utf8');
	expect(viewport).not.toMatch(/user-scalable\s*=\s*(no|0)|maximum-scale/);
	expect(readFileSync('e2e/board.spec.ts', 'utf8')).toContain('I-316: fields never zoom');
});
