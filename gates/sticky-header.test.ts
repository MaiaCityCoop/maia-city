// I-40: the dashboard's top bar (brand, the tabs, who is signed in) stays at the top of the
// viewport while the page scrolls, above the content but below the nav pill and the chat.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/routes/+page.svelte', import.meta.url), 'utf8');
const style = page.slice(page.indexOf('<style>'));
/** The declarations of the first rule whose selector is exactly `sel`. */
function rule(sel: string) {
	const m = style.match(new RegExp(`(?:^|\\n)\\t${sel.replace('.', '\\.')} \\{([^}]*)\\}`));
	return m?.[1] ?? '';
}
const decl = (body: string, prop: string) =>
	body.match(new RegExp(`(?:^|\\s)${prop}:\\s*([^;]+);`))?.[1].trim();

test('the header with the tabs is sticky at the top', () => {
	expect(page).toMatch(/<header>[\s\S]*<nav aria-label="Main">[\s\S]*<\/header>/);
	const h = rule('header');
	expect(decl(h, 'position')).toBe('sticky');
	expect(decl(h, 'top')).toBeDefined();
});

test('it stacks above the content and below the nav pill (40) and the chat (50)', () => {
	const z = Number(decl(rule('header'), 'z-index'));
	expect(z).toBeGreaterThan(0);
	expect(z).toBeLessThan(40);
});

test('no ancestor clips it: main sets no overflow', () => {
	expect(decl(rule('main'), 'overflow')).toBeUndefined();
	expect(decl(rule('main'), 'overflow-y')).toBeUndefined();
});
