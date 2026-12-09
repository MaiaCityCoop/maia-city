// I-40: the dashboard's top bar stays at the top of the viewport while the page scrolls, above the
// content but below the nav pill and the chat. I-154: it holds the brand only; the tabs are gone.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/routes/+page.svelte', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../src/routes/+layout.svelte', import.meta.url), 'utf8');
/** A layer of the one z-index scale (I-184): var(--z-name) read from +layout.svelte. */
const layer = (v: string | undefined) => {
	const name = v?.match(/^var\((--z-[\w-]+)\)$/)?.[1];
	return Number(name ? layout.match(new RegExp(`${name}:\\s*(-?\\d+);`))?.[1] : v);
};
const style = page.slice(page.indexOf('<style>'));
/** The declarations of the first rule whose selector is exactly `sel`. */
function rule(sel: string) {
	const m = style.match(new RegExp(`(?:^|\\n)\\t${sel.replace('.', '\\.')} \\{([^}]*)\\}`));
	return m?.[1] ?? '';
}
const decl = (body: string, prop: string) =>
	body.match(new RegExp(`(?:^|\\s)${prop}:\\s*([^;]+);`))?.[1].trim();

test('the header is sticky at the top', () => {
	expect(page).toMatch(/<header>[\s\S]*<h1>[\s\S]*<\/header>/);
	const h = rule('header');
	expect(decl(h, 'position')).toBe('sticky');
	expect(decl(h, 'top')).toBeDefined();
});

test('it stacks above the content and below the nav pill (40) and the chat (50)', () => {
	const z = layer(decl(rule('header'), 'z-index'));
	expect(z).toBeGreaterThan(0);
	expect(z).toBeLessThan(40);
	expect(z).toBeLessThan(layer('var(--z-nav)'));
	expect(z).toBeLessThan(layer('var(--z-modal)'));
});

test('no ancestor clips it: main sets no overflow', () => {
	expect(decl(rule('main'), 'overflow')).toBeUndefined();
	expect(decl(rule('main'), 'overflow-y')).toBeUndefined();
});
