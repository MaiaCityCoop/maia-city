// I-48: on the intent board the page itself never scrolls; every column scrolls inside its own
// area. The chain that makes it so: the layout holds the page to the viewport when main fits,
// main and the board's wrapper pass the remaining height down (min-height 0), and each column
// is its own vertical scroller. Read from the sources, like the sticky header (I-40).
// v2 (I-327): the grid and its columns are KanbanBoard's; the board draws it with fill.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const board = read('../src/lib/IntentBoard.svelte');
const kanban = read('../src/lib/KanbanBoard.svelte');
const page = read('../src/routes/+page.svelte');
const layout = read('../src/routes/+layout.svelte');

/** The declarations of the first top-level rule whose selector is exactly `sel`. */
function rule(src: string, sel: string) {
	const style = src.slice(src.indexOf('<style>'));
	const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return style.match(new RegExp(`\\n\\t${esc} \\{([^}]*)\\}`))?.[1] ?? '';
}
const decl = (body: string, prop: string) =>
	body.match(new RegExp(`(?:^|\\s)${prop}:\\s*([^;]+);`))?.[1].trim();

test('the layout holds the page to the viewport when main fits', () => {
	const r = rule(layout, '.page:has(> :global(main.fit))');
	expect(decl(r, 'height')).toBe('100dvh');
	expect(decl(r, 'min-height')).toBe('0');
});

test('main fits on the board view and passes its height down', () => {
	expect(page).toMatch(/<main class:fit=\{[^}]*view === 'intents'[^}]*\}>/);
	const r = rule(page, 'main.fit');
	expect(decl(r, 'display')).toBe('flex');
	expect(decl(r, 'flex-direction')).toBe('column');
	expect(decl(r, 'min-height')).toBe('0');
});

test('the board takes the height left and does not grow past it', () => {
	expect(board).toMatch(/<div class="intents">[\s\S]*<KanbanBoard\b[^/]*?\sfill\s/);
	const w = rule(board, '.intents');
	expect(decl(w, 'flex')).toBe('1');
	expect(decl(w, 'min-height')).toBe('0');
	expect(decl(w, 'flex-direction')).toBe('column');
	const b = rule(kanban, '.board.fill');
	expect(decl(b, 'flex')).toBe('1');
	expect(decl(b, 'min-height')).toBe('0');
	expect(decl(b, 'align-items')).toBe('stretch');
});

test('each column scrolls on its own, header kept in view', () => {
	const c = rule(kanban, '.fill > .column');
	expect(decl(c, 'overflow-y')).toBe('auto');
	expect(decl(c, 'min-height')).toBe('0');
	expect(decl(rule(kanban, '.fill > .column > :global(header)'), 'position')).toBe('sticky');
});

test('on a phone the columns sit side by side, not stacked down the page', () => {
	const phone = kanban.slice(kanban.indexOf('@media (max-width: 760px)'));
	expect(phone).not.toMatch(/grid-template-columns:\s*1fr;/);
});
