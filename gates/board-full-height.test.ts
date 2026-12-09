// I-57: the board's columns run to the bottom of the screen, and the board starts with its
// columns, not a page header (I-80, 2026-12-07: no stage strip either). Measured at 2000x1250
// before the change: the columns ended 204 px above the window's bottom, held off by main's 7rem
// bottom padding (room for the nav pill) and the footer. Now main.fit keeps under 1rem of it;
// each column carries the pill's room inside itself, so its last card still scrolls clear of the
// pill. Read from the sources, like I-48 (G-67). v2 (I-196): the shell's bottom bar places the pill,
// so the pill's distance from the bottom is the bar's.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const board = read('../src/lib/IntentBoard.svelte');
const page = read('../src/routes/+page.svelte');
const pill = read('../src/lib/NavPill.svelte');
const bar = read('../src/lib/shell/BottomBar.svelte');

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
	expect(markup).toMatch(
		/<div class="board">[\s\S]*<section\s+class="column"[^>]*data-status=\{board\.status\}/
	);
});

test('on the board, main leaves under 1rem below the columns', () => {
	expect(rem(decl(rule(page, 'main.fit'), 'padding-bottom'))).toBeLessThan(1);
});

test('each column carries room for the nav pill, so its last card scrolls clear of it', () => {
	const room = rem(decl(rule(bar, '.bar'), 'bottom')) + rem(decl(rule(pill, '.star'), 'height'));
	expect(room).toBeGreaterThan(0);
	expect(rem(decl(rule(board, '.column'), 'padding-bottom'))).toBeGreaterThanOrEqual(room);
});
