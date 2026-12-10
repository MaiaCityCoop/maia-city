// I-235: the bottom of the screen is one brand-dark control area (Samuel, 2026-12-09). Every
// button of the bottom bar and the nav pill is a navy control with light icons, drawn by the one
// `.control` style in +layout.svelte. An open aside's toggle stays dark and becomes that drawer's
// close tab: a half circle that slides with the drawer's edge. The avenMAIA chat (from I-231) has no
// header, is closed by the same half-circle tab at its bottom centre, sits closer to the bar, is a
// little larger, and keeps the newest message in view through one scroll rule. Read from the
// sources; the contrast is computed from the tokens.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { drawerToggle } from '../src/lib/shell/drawer-tab';

const read = (f: string) => readFileSync(`src/${f}`, 'utf8');
const layout = read('routes/+layout.svelte');
const bar = read('lib/shell/BottomBar.svelte');
const shell = read('lib/shell/Shell.svelte');
const pill = read('lib/NavPill.svelte');
const chat = read('lib/MaiaChat.svelte');

/** The declarations of the first rule whose selector is exactly `sel`. */
function rule(src: string, sel: string) {
	const style = src.slice(src.indexOf('<style>'));
	const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return style.match(new RegExp(`\\n\\t+${esc} \\{([^}]*)\\}`))?.[1] ?? '';
}
const decl = (body: string, prop: string) =>
	body.match(new RegExp(`(?:^|\\s)${prop}:\\s*([^;]+);`))?.[1]?.trim();
const token = (name: string) => layout.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`))?.[1];

/** WCAG relative luminance and contrast ratio of two #rrggbb colours. */
function luminance(hex: string) {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
	return (hi + 0.05) / (lo + 0.05);
};
/** A length in rem (1rem = 16px). */
const rem = (v: string | undefined) => {
	const m = /^([\d.]+)rem$/.exec(v ?? '');
	return m ? Number(m[1]) : NaN;
};

test('one dark control style: navy with light ink, AA contrast or better', () => {
	const control = rule(layout, ':global(.control, button.control)');
	expect(decl(control, 'background')).toBe('var(--navy)');
	expect(decl(control, 'color')).toBe('var(--navy-ink)');
	expect(contrast(token('navy')!, token('navy-ink')!)).toBeGreaterThanOrEqual(4.5);
});

test('the bar and the pill use it; the light translucent card look is gone', () => {
	for (const src of [bar, pill]) expect(src).not.toContain('var(--card) 80%');
	expect(bar).toMatch(/class="round control" aria-label=\{BACK\[s\.back\.to\]\}/);
	expect(pill).toMatch(/<nav class="pill control" aria-label="Quick">/);
	// The account menu stays light.
	expect(decl(rule(pill, '.account'), 'background')).toBe('var(--card)');
});

test('one close-tab shape: a half circle, for both drawers and the chat', () => {
	for (const side of ['down', 'left', 'right']) {
		const r = rule(layout, `:global(.close-tab.${side})`);
		expect(decl(r, 'border-radius')).toMatch(/999px/);
	}
	// I-283: the chat's tab is the card's own (its colour), so it is not a dark control; its look
	// and place are held by gates/chat-phone.test.ts.
	expect(chat).toMatch(/<button class="close-tab down" aria-label="Close" onclick=\{onClose\}>/);
});

test("each aside's button is a dark control, and its drawer's close tab while open", () => {
	for (const side of ['left', 'right'] as const) {
		const other = side === 'left' ? 'right' : 'left';
		for (const open of [null, other] as const) {
			const t = drawerToggle(side, open);
			expect(t.class.split(' ')).toEqual(['round', 'control', 'toggle']);
			expect(t.icon).toBe(`panel-${side}`);
		}
		const tab = drawerToggle(side, side);
		// The tab bulges out of the drawer's free edge, away from the side it opened from.
		expect(tab.class.split(' ')).toEqual(['round', 'control', 'toggle', 'close-tab', other]);
		expect(tab.icon).toBe('x');
		expect(bar).toContain(`{@const t = drawerToggle('${side}', shell.drawer)}`);
	}
	expect(bar.match(/class=\{t\.class\}/g)?.length).toBe(2);
});

test("an open drawer's toggle slides with the drawer's edge", () => {
	// I-257 made it a little wider (gates/drawer-phone.test.ts holds its size).
	expect(layout).toMatch(/--drawer-width: min\([\d.]+rem, \d+vw\);/);
	expect(decl(rule(shell, '.side'), 'width') ?? shell).toContain('var(--drawer-width)');
	const open = rule(bar, '.toggle.close-tab');
	expect(decl(open, 'transition')).toMatch(/transform/);
	expect(bar).toMatch(/\.start \.toggle\.close-tab \{[^}]*translateX\(calc\(var\(--drawer-width\)/);
	expect(bar).toMatch(
		/\.end \.toggle\.close-tab \{[^}]*translateX\(calc\(-1 \* var\(--drawer-width\)/
	);
});

test('the chat has no header, sits lower and is a little larger', () => {
	const markup = chat.slice(chat.indexOf('</script>'), chat.indexOf('<style>'));
	expect(markup).not.toContain('<header>');
	expect(markup).not.toMatch(/orchestrates intents/i);
	const c = rule(chat, '.chat');
	// Before: bottom 6.5rem, width min(36rem, ...), max-height min(70vh, 40rem). I-283: its close
	// tab's lower edge keeps the bar's gap above the pill (gates/chat-phone.test.ts).
	expect(decl(c, 'bottom')).toBe('calc(var(--pill-safe) + 1rem + var(--pill-height) * 1.5)');
	const width = Number(decl(c, 'width')?.match(/^min\(([\d.]+)rem/)?.[1]);
	expect(width).toBeGreaterThan(36);
	expect(width).toBeLessThanOrEqual(42);
	const height = decl(c, 'max-height')?.match(/^min\((\d+)vh, ([\d.]+)rem\)$/);
	expect(Number(height?.[1])).toBeGreaterThan(70);
	expect(Number(height?.[1])).toBeLessThanOrEqual(80);
	expect(rem(`${height?.[2]}rem`)).toBeGreaterThan(40);
	expect(rem(`${height?.[2]}rem`)).toBeLessThanOrEqual(46);
});

test('the chat keeps the newest message in view through one rule', () => {
	expect(chat).not.toContain('queueMicrotask');
	expect(chat.match(/scrollTo\(/g)?.length).toBe(1);
	// The rule runs after the DOM is updated (an effect) and follows everything that grows the log.
	const effect = chat.slice(chat.lastIndexOf('$effect(', chat.indexOf('scrollTo(')));
	for (const dep of ['messages.length', 'liveText', 'liveSteps.length', 'busy', 'error', 'loading'])
		expect(effect.slice(0, effect.indexOf('scrollTo('))).toContain(dep);
});
