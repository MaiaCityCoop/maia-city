// I-57: the board's columns run to the bottom of the screen, and the board starts with its
// columns, not a page header (I-80, 2026-12-07: no stage strip either). Measured at 2000x1250
// before the change: the columns ended 204 px above the window's bottom, held off by main's 7rem
// bottom padding (room for the nav pill) and the footer. Now main.fit keeps under 1rem of it;
// each column carries the pill's room inside itself, so its last card still scrolls clear of the
// pill. Read from the sources, like I-48 (G-67). v2 (I-196): the shell's bottom bar places the pill,
// so the pill's distance from the bottom is the bar's. v3 (I-293, Samuel's iPhone, 2026-12-10): on a
// phone the columns ended above a grey band with a hard edge. The board scrolls sideways, so it
// clips below its padding box too, and its 0.4rem could not hold --shadow (8 px offset + 24 px
// blur reach 32 px down); and the gap below the columns (main.fit's 0.75rem plus the board's
// 0.4rem, 18.4 px) was a little too large. Now at 390 px the column's shadow fits inside the
// board's bottom padding, and that padding is all the gap left, about a third less. v4 (I-327):
// the grid and its columns are KanbanBoard's; the intent board draws it with fill.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const board = read('../src/lib/IntentBoard.svelte');
const kanban = read('../src/lib/KanbanBoard.svelte');
const page = read('../src/routes/+page.svelte');
const pill = read('../src/lib/NavPill.svelte');
const bar = read('../src/lib/shell/BottomBar.svelte');
const layout = read('../src/routes/+layout.svelte');

/** The declarations of the first top-level rule whose selector is exactly `sel`. */
function rule(src: string, sel: string) {
	const style = src.slice(src.indexOf('<style>'));
	const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return style.match(new RegExp(`\\n\\t${esc} \\{([^}]*)\\}`))?.[1] ?? '';
}
const decl = (body: string, prop: string) =>
	body.match(new RegExp(`(?:^|\\s)${prop}:\\s*([^;]+);`))?.[1].trim();
/** A length in rem (1rem = 16px). */
const rem = (v: string | undefined) => {
	const m = /^([\d.]+)(rem|px)$/.exec(v ?? '');
	if (!m) return NaN;
	return m[2] === 'px' ? Number(m[1]) / 16 : Number(m[1]);
};

test('the board has no page header and no counters', () => {
	const markup = board.slice(board.indexOf('</script>'), board.indexOf('<style>'));
	expect(markup).not.toContain('class="hero"');
	expect(markup).not.toContain('Intent board');
	expect(markup).not.toContain('Every piece of work');
	expect(markup).not.toMatch(/in flight|class="stats"|class="status"|class="pulse"/);
	expect(board).not.toMatch(/\binFlight\b/);
	// Kept: the columns; the sync state only as an attribute on them (e2e reads it).
	expect(markup).not.toContain('class="pipeline"');
	expect(markup).toMatch(/<KanbanBoard\b[\s\S]*?\sstatus=\{board\.status\}/);
	expect(kanban).toMatch(
		/<div\s+class="board"[\s\S]*<section\s+class="column"[^>]*data-status=\{status\}/
	);
});

test('on the board, main leaves under 1rem below the columns', () => {
	expect(rem(decl(rule(page, 'main.fit'), 'padding-bottom'))).toBeLessThan(1);
});

test('each column carries room for the nav pill, so its last card scrolls clear of it', () => {
	const room = rem(decl(rule(bar, '.bar'), 'bottom')) + rem(decl(rule(pill, '.star'), 'height'));
	expect(room).toBeGreaterThan(0);
	expect(rem(decl(rule(kanban, '.fill > .column'), 'padding-bottom'))).toBeGreaterThanOrEqual(room);
});

/** The bodies of the media queries that hold at 390 px (max-width 390px or wider), joined. */
function phone(src: string) {
	const style = src.slice(src.indexOf('<style>'));
	const bodies: string[] = [];
	for (const m of style.matchAll(/@media \(max-width: (\d+)px\) \{/g)) {
		if (Number(m[1]) < 390) continue;
		const open = m.index! + m[0].length - 1;
		for (let i = open, depth = 0; i < style.length; i++) {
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
function inner(body: string, sel: string) {
	const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return body.match(new RegExp(`\\n\\t\\t${esc} \\{([^}]*)\\}`))?.[1] ?? '';
}
/** A length in px; 0 is 0. */
const px = (v: string | undefined) => (v === '0' ? 0 : rem(v) * 16);
/** How far a box-shadow reaches below its box: per layer y offset + blur + spread, the largest. A
 *  token is read from +layout.svelte; colours (rgb(), color-mix(), var()) are dropped first. */
function below(shadow: string) {
	let s = shadow.replace(
		/^var\((--[\w-]+)\)$/,
		(_, t) => layout.match(new RegExp(`${t}:\\s*([^;]+);`))![1]
	);
	while (/[\w-]+\([^()]*\)/.test(s)) s = s.replace(/[\w-]+\([^()]*\)/g, '');
	return Math.max(
		...s.split(',').map((layer) => {
			const [, y = 0, blur = 0, spread = 0] = layer
				.trim()
				.split(/\s+/)
				.filter((t) => /^-?[\d.]+(px|rem)?$/.test(t))
				.map((t) => (/^-?[\d.]+$/.test(t) ? Number(t) : px(t)));
			return y + blur + spread;
		})
	);
}
const onPhone = (src: string, sel: string, prop: string) =>
	decl(inner(phone(src), sel), prop) ?? decl(rule(src, sel), prop);

test("on a phone the column's shadow fits inside the board's bottom padding", () => {
	expect(decl(rule(kanban, '.board'), 'overflow-x')).toBe('auto');
	const reach = below(onPhone(kanban, '.column', 'box-shadow')!);
	expect(reach).toBeGreaterThan(0);
	expect(reach).toBeLessThanOrEqual(px(onPhone(kanban, '.board.fill', 'padding-bottom')));
});

test('on a phone the gap below the columns is about a third smaller than 18.4 px', () => {
	const gap =
		px(onPhone(page, 'main.fit', 'padding-bottom')) +
		px(onPhone(kanban, '.board.fill', 'padding-bottom'));
	expect(gap).toBeGreaterThan(0);
	expect(gap).toBeLessThanOrEqual(18.4 * 0.72);
});

test('wide screens keep the design shadow and their spacing', () => {
	expect(decl(rule(kanban, '.column'), 'box-shadow')).toBe('var(--shadow)');
	expect(decl(rule(kanban, '.board'), 'padding-bottom')).toBe('0.4rem');
	expect(decl(rule(page, 'main.fit'), 'padding-bottom')).toBe('0.75rem');
});
