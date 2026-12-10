// G (I-80) The board has no stage strip. Samuel, 2026-12-07: the numbered strip above the columns
// (01 Idea ... 08 Live, each with its count) repeats every column's own icon, name and count. It is
// gone; the columns keep their headers, the collapsed Live strip keeps its count, the decision box
// stays, and the sync state stays readable as data-status, now on each column (e2e reads it).
// v2 (I-327): the columns are drawn by KanbanBoard, which puts the board's status on each one.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const board = read('../src/lib/IntentBoard.svelte');
const kanban = read('../src/lib/KanbanBoard.svelte');
const markup = board.slice(board.indexOf('</script>'), board.indexOf('<style>'));
const style = board.slice(board.indexOf('<style>'));

test('no stage strip above the columns', () => {
	expect(markup).not.toContain('class="pipeline"');
	expect(markup).not.toMatch(/class="step"/);
	expect(style).not.toMatch(/\.pipeline\b/);
	expect(read('../e2e/board.spec.ts')).not.toContain('.pipeline');
});

test('the columns keep their icon, name and count; Live keeps its count when collapsed', () => {
	expect(markup).toMatch(
		/<header[^>]*>[\s\S]*?<Icon name=\{s\}[\s\S]*?COLUMN_LABEL\[s\][\s\S]*?class="n"/
	);
	expect(markup).toMatch(/class="strip"[\s\S]*?class="n">\{inColumn\(s\)\.length\}/);
	expect(markup).toContain('class="decisions"');
});

test('the sync state is still readable, on each column', () => {
	expect(markup).toMatch(/<KanbanBoard\b[\s\S]*?\sstatus=\{board\.status\}/);
	expect(kanban).toMatch(/<section\s+class="column"[^>]*data-status=\{status\}/);
});
