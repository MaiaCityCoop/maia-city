// I-89: calm logo hover, the account menu centred on the logo, the profile hex yellow at rest.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const pill = readFileSync('src/lib/NavPill.svelte', 'utf8');
const css = pill.split('<style>')[1] as string;
const rule = (selector: string) =>
	css.includes(`\t${selector} {`) ? css.split(`\t${selector} {`)[1]!.split('}')[0]! : '';

test('hovering the logo only makes it a tenth larger', () => {
	// The page's global button:hover paints the border navy; this rule outranks it.
	const hover = rule('.star:hover:not(:disabled)');
	expect(hover).toContain('border-color: var(--amber)');
	expect(hover).toContain('transform: scale(1.1)');
	expect(hover).not.toMatch(/background|box-shadow|outline/);
});

test('the account menu is centred on the logo button', () => {
	expect(pill).toMatch(/bind:this=\{star\}\s+class="star"/);
	expect(pill).toContain('(star ?? button).getBoundingClientRect()');
});

test('the profile hex is yellow at rest', () => {
	expect(rule('.me::before')).toContain('background: var(--amber)');
});
