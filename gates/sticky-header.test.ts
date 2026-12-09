// I-40: the dashboard's top bar stays at the top of the viewport while the page scrolls, above the
// content but below the nav pill and the chat. I-154: it holds the brand only; the tabs are gone.
// v2 (I-196): the top bar is the app shell's (src/lib/shell/Shell.svelte): the logo and the route's
// title; the pill sits in the shell's bottom bar, which stays above it.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const page = read('../src/routes/+page.svelte');
const shell = read('../src/lib/shell/Shell.svelte');
const bar = read('../src/lib/shell/BottomBar.svelte');
/** The declarations of the first rule whose selector is exactly `sel`. */
function rule(src: string, sel: string) {
	const style = src.slice(src.indexOf('<style>'));
	const m = style.match(new RegExp(`(?:^|\\n)\\t${sel.replace('.', '\\.')} \\{([^}]*)\\}`));
	return m?.[1] ?? '';
}
const decl = (body: string, prop: string) =>
	body.match(new RegExp(`(?:^|\\s)${prop}:\\s*([^;]+);`))?.[1].trim();

test('the header is sticky at the top', () => {
	expect(shell).toMatch(/<header class="top">[\s\S]*<h1>[\s\S]*<\/header>/);
	const h = rule(shell, '.top');
	expect(decl(h, 'position')).toBe('sticky');
	expect(decl(h, 'top')).toBeDefined();
});

test('it stacks above the content and below the bottom bar and the chat (50)', () => {
	const z = Number(decl(rule(shell, '.top'), 'z-index'));
	expect(z).toBeGreaterThan(0);
	expect(z).toBeLessThan(Number(decl(rule(bar, '.bar'), 'z-index')));
	expect(z).toBeLessThan(50);
});

test('no ancestor clips it: main sets no overflow', () => {
	expect(decl(rule(page, 'main'), 'overflow')).toBeUndefined();
	expect(decl(rule(page, 'main'), 'overflow-y')).toBeUndefined();
});
