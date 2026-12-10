// I-293: the board on a phone (Samuel, 2026-12-10, from an iPhone). The columns ended above a grey
// band with a hard edge: the board scrolls sideways (overflow-x: auto), so it clips what sticks out
// below its padding box too, and its 0.4rem of padding could not hold the column's shadow
// (--shadow's 8 px offset and 24 px blur reach 32 px down), so the shadow was cut flat. And the gap
// from the columns to the screen's bottom was a little too large (main.fit's 0.75rem plus the
// board's 0.4rem, 18.4 px). Now, at 390 px, the column's shadow fits inside the board's bottom
// padding and that padding is all the gap left: about a third less. Wide screens keep --shadow and
// their spacing. Read from the sources, like G-148: the geometry is computed from the styles.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const board = read('../src/lib/IntentBoard.svelte');
const page = read('../src/routes/+page.svelte');
const layout = read('../src/routes/+layout.svelte');

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const styleOf = (src: string) => src.slice(src.indexOf('<style>'));
/** The declarations of the first top-level rule whose selector is exactly `sel`. */
const rule = (src: string, sel: string) =>
	styleOf(src).match(new RegExp(`\\n\\t${esc(sel)} \\{([^}]*)\\}`))?.[1] ?? '';
/** The bodies of the media queries that hold at 390 px (max-width 390px or wider), joined. */
function phone(src: string) {
	const style = styleOf(src);
	const bodies: string[] = [];
	for (const m of style.matchAll(/@media \(max-width: (\d+)px\) \{/g)) {
		if (Number(m[1]) < 390) continue;
		const open = m.index! + m[0].length - 1;
		let depth = 0;
		for (let i = open; i < style.length; i++) {
			if (style[i] === '{') depth++;
			if (style[i] === '}' && --depth === 0) {
				bodies.push(style.slice(open + 1, i));
				break;
			}
		}
	}
	return bodies.join('\n');
}
/** The declarations of `sel` inside a media body (one level deeper). */
const inner = (body: string, sel: string) =>
	body.match(new RegExp(`\\n\\t\\t${esc(sel)} \\{([^}]*)\\}`))?.[1] ?? '';
const decl = (body: string, prop: string) =>
	body.match(new RegExp(`(?:^|\\s)${prop}:\\s*([^;]+);`))?.[1].trim();
/** A length in px (1rem = 16px); 0 is 0. */
const px = (v: string | undefined) => {
	if (v === '0') return 0;
	const m = /^(-?[\d.]+)(rem|px)$/.exec(v ?? '');
	if (!m) return NaN;
	return m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1]);
};
/** How far a box-shadow reaches below its box: per layer y offset + blur + spread, the largest.
 *  Colours are functions (rgb(), color-mix(), var()), dropped innermost first before the split. */
function below(shadow: string) {
	// A token (var(--shadow), var(--shadow-close), I-371) is read from +layout.svelte.
	const token = /^var\((--[\w-]+)\)$/.exec(shadow)?.[1];
	let s = token ? layout.match(new RegExp(`${esc(token)}:\\s*([^;]+);`))![1] : shadow;
	while (/[\w-]+\([^()]*\)/.test(s)) s = s.replace(/[\w-]+\([^()]*\)/g, '');
	return Math.max(
		...s.split(',').map((layer) => {
			const lengths = layer
				.trim()
				.split(/\s+/)
				.filter((t) => /^-?[\d.]+(px|rem)?$/.test(t))
				.map(px);
			const [, y = 0, blur = 0, spread = 0] = lengths;
			return y + blur + spread;
		})
	);
}

const phoneBoard = phone(board);
const columnShadow = () =>
	decl(inner(phoneBoard, '.column'), 'box-shadow') ?? decl(rule(board, '.column'), 'box-shadow')!;
const boardPad = () =>
	px(
		decl(inner(phoneBoard, '.board'), 'padding-bottom') ??
			decl(rule(board, '.board'), 'padding-bottom')
	);
const mainPad = () =>
	px(
		decl(inner(phone(page), 'main.fit'), 'padding-bottom') ??
			decl(rule(page, 'main.fit'), 'padding-bottom')
	);

test('the board still scrolls sideways and clips below, as before', () => {
	expect(decl(rule(board, '.board'), 'overflow-x')).toBe('auto');
	expect(decl(inner(phoneBoard, '.board'), 'scroll-snap-type')).toBe('x mandatory');
});

test("on a phone the column's shadow fits inside the board's bottom padding", () => {
	const reach = below(columnShadow());
	expect(reach).toBeGreaterThan(0);
	expect(reach).toBeLessThanOrEqual(boardPad());
});

test('on a phone the gap below the columns is about a third smaller than 18.4 px', () => {
	const gap = mainPad() + boardPad();
	expect(gap).toBeGreaterThan(0);
	expect(gap).toBeLessThanOrEqual(18.4 * 0.72);
});

test('wide screens keep the design shadow and their spacing', () => {
	expect(decl(rule(board, '.column'), 'box-shadow')).toBe('var(--shadow)');
	expect(decl(rule(board, '.board'), 'padding-bottom')).toBe('0.4rem');
	expect(decl(rule(page, 'main.fit'), 'padding-bottom')).toBe('0.75rem');
});
