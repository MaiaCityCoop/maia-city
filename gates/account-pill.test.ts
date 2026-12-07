// G (I-71) The account lives in the bottom nav pill. Samuel, 2026-12-07: the top bar carried
// 'Samuel · admin' and Sign out while the pill's right wing showed initials that did nothing.
// Now the top bar holds neither; the pill's right wing is a button with the signed-in person's
// initial that opens a small menu above it (name, role, Sign out), closed by Escape or a click
// outside and kept inside the screen; and every signed-in person has the pill, so non-admins
// can still sign out. The star (avenMAIA) stays for admins only.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const page = readFileSync('src/routes/+page.svelte', 'utf8');
const pill = readFileSync('src/lib/NavPill.svelte', 'utf8');
const header = page.slice(page.indexOf('<header>'), page.indexOf('</header>'));

test('the top bar no longer shows the name, the role or Sign out', () => {
	expect(header).not.toContain('class="who"');
	expect(header).not.toMatch(/Sign out/);
	expect(header).not.toMatch(/onclick=\{signOut\}/);
});

test("the pill's right wing is the account button with the person's initial", () => {
	expect(pill).toMatch(/me\.name\.trim\(\)\[0\]/);
	expect(pill).toMatch(/aria-label=\{`Account: \$\{me\.name\}`\}/);
	expect(pill).toMatch(/aria-haspopup="menu"/);
	expect(pill).toMatch(/aria-expanded=\{open\}/);
});

test('the menu shows name and role, signs out, closes on Escape or outside, stays on screen', () => {
	const menu = pill.slice(pill.indexOf('<div class="account" role="menu"'));
	expect(menu).toMatch(/\{me\.name\}/);
	expect(menu).toMatch(/\{me\.role\}/);
	expect(menu).toMatch(/role="menuitem"[^>]*onclick=\{onSignOut\}[^>]*>Sign out</);
	expect(pill).toMatch(/e\.key === 'Escape'/);
	expect(pill).toMatch(/onpointerdown=\{outside\}/);
	expect(pill).toMatch(/window\.innerWidth - w - MARGIN/);
	expect(pill).toMatch(/b\.left \+ b\.width \/ 2 - w \/ 2/);
});

test('every signed-in person has the pill; only admins get the star', () => {
	const at = page.indexOf('<NavPill');
	expect(at).toBeGreaterThan(-1);
	const before = page.slice(0, at);
	expect(before.slice(before.lastIndexOf('{#if')).trim()).toMatch(/^\{#if me && !handoffTo/);
	expect(page.slice(at, page.indexOf('/>', at))).toMatch(/onMaia=\{isAdmin \?/);
	expect(page.slice(at, page.indexOf('/>', at))).toMatch(/onSignOut=\{signOut\}/);
	expect(pill).toMatch(/\{#if onMaia\}/);
});
