// G (I-364) The landing's social links. Samuel, 2026-12-10 (a phone screenshot of the landing):
// the social links go above the waitlist button, and Instagram sits on the same row as YouTube and
// LinkedIn. The five tiles read low-high-low-high-low on one shape for every width; the shape's
// size, the tiles' tops and the snapping anchor follow from the cells (no second copy), and the
// socials come before the button in the markup, so a phone shows them above it and tabs to them
// first. Wide screens still put them right of the button (absolute), base on the button's row.
// Added the same day (same phone view): the phone sky is taller, cropped from the top of the plan
// (y 0) to under the singularity's label (y 580), and on the smallest screens the scene's two
// lines sit in that sky as HTML text in the scene's colours, not as a row under it.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const src = readFileSync('src/lib/Landing.svelte', 'utf8');

function cells(): number[][] {
	const m = src.match(/const SOCIAL_CELLS = (\[[\s\S]*?\]);\n/);
	expect(m).not.toBeNull();
	return JSON.parse(m![1].replace(/\s+/g, ''));
}

test('Instagram sits on the base row between YouTube and LinkedIn: low-high-low-high-low', () => {
	expect(cells()).toEqual([
		[-2, 0],
		[-1, -0.5],
		[0, 0],
		[1, -0.5],
		[2, 0]
	]);
	const order = [...src.matchAll(/\{ name: '(\w+)'/g)].map((m) => m[1]);
	expect(order).toEqual(['YouTube', 'TikTok', 'Instagram', 'X', 'LinkedIn']);
});

test('height, tops and the snapping anchor are derived from the cells', () => {
	expect(src).not.toMatch(/const TRI_H = 2 \* ROW/);
	expect(src).not.toMatch(/ay = top \+ 1\.5 \* ROW/);
	expect(src).toMatch(/const SOCIAL_H = \(BASE_ROW - TOP_ROW \+ 1\) \* ROW/);
	expect(src).toMatch(
		/const socialTop = \(i: number\) => \(SOCIAL_CELLS\[i\]\[1\] - TOP_ROW\) \* ROW/
	);
	expect(src).toMatch(/ay = top \+ \(BASE_ROW - TOP_ROW \+ 0\.5\) \* ROW/);
	expect(src).not.toMatch(/triangle/i);
});

test('the socials come before the waitlist button in the markup (above it on a phone, tabbed first)', () => {
	const actions = src.slice(src.indexOf('<div class="actions">'));
	const nav = actions.indexOf('class="socials"');
	const cta = actions.indexOf('class="cta"');
	expect(nav).toBeGreaterThan(-1);
	expect(cta).toBeGreaterThan(nav);
});

const narrow = src.slice(
	src.indexOf('@media (max-width: 1000px)'),
	src.indexOf('@media (max-width: 560px)')
);
const phone = src.slice(src.indexOf('@media (max-width: 560px)'));

test('the phone sky runs from the top of the plan to under the singularity, horizon labels in view', () => {
	expect(narrow).toMatch(/aspect-ratio: 1440 \/ 580;/);
	expect(narrow).not.toMatch(/margin-top: calc\(-120/);
	expect(narrow).toMatch(/top: calc\(100vw \* 450 \/ 1440/);
});

test("on phones the two lines sit over the sky in the scene's colours (cream night, navy sun)", () => {
	const worlds = phone.slice(
		phone.indexOf('.worlds {'),
		phone.indexOf('}', phone.indexOf('.worlds {'))
	);
	expect(worlds).toMatch(/position: absolute;/);
	expect(worlds).toMatch(/top: 0;/);
	expect(phone).toMatch(/\.worlds span \{[^}]*color: #fff4dc;/);
	expect(phone).toMatch(/\.worlds span:last-child \{[^}]*color: #13294a;/);
	expect(src).toMatch(/<p class="worlds" aria-hidden="true">/);
});
