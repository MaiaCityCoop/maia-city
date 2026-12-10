// I-290: the nav pill's logo is a true circle. The logo's own disc in singularity.svg is not
// round and does not reach its viewBox edges, so the circle comes from the button: a 1:1 box that
// never shrinks, filled with the disc's navy and clipping its content to the ring.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const pill = readFileSync('src/lib/NavPill.svelte', 'utf8');
const css = pill.split('<style>')[1] as string;
const rule = (selector: string) =>
	css.includes(`\t${selector} {`) ? css.split(`\t${selector} {`)[1]!.split('}')[0]! : '';
const decl = (body: string, prop: string) =>
	body.match(new RegExp(`(?:^|[\\s;])${prop}:\\s*([^;]+);`))?.[1]?.trim() ?? null;
const svg = readFileSync('src/lib/assets/singularity.svg', 'utf8');
const layout = readFileSync('src/routes/+layout.svelte', 'utf8');

test("the logo's disc is what the button must make up for", () => {
	// Ground truth the fix rests on: the disc is the SVG's first, navy shape.
	expect(svg.match(/fill="(#[0-9a-fA-F]{6})"/)?.[1]?.toLowerCase()).toBe('#1f2c4a');
});

test('nothing light shows inside the gold ring', () => {
	const star = rule('.star');
	const disc = svg.match(/fill="(#[0-9a-fA-F]{6})"/)![1]!.toLowerCase();
	// The fill is a token (rule 34), and the token is the disc's own colour.
	expect(decl(star, 'background')).toBe('var(--logo-disc)');
	expect(layout.match(/--logo-disc:\s*(#[0-9a-fA-F]{6});/)?.[1]?.toLowerCase()).toBe(disc);
	expect(decl(star, 'overflow')).toBe('hidden');
	expect(decl(star, 'border-radius')).toBe('50%');
	expect(decl(star, 'border')).toBe('2px solid var(--amber)');
});

test('the button is never squeezed into an oval', () => {
	const star = rule('.star');
	expect(decl(star, 'width')).toBe(decl(star, 'height'));
	expect(decl(star, 'aspect-ratio')).toBe('1');
	expect(decl(star, 'flex')).toBe('none');
	expect(pill).toMatch(/class="star"[\s\S]*?<Logo size="100%" \/>/);
});
