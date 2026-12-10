// I-290: the nav pill's logo is a true circle (Samuel, 2026-12-10, on an iPhone: a thin light gap
// inside the gold ring, the disc a little oval). The logo's own disc in singularity.svg is not round
// and stops short of its viewBox, so the circle comes from the button: a 1:1 box that never
// shrinks, filled with the disc's navy and clipping its content to the ring. Measures the disc from
// the SVG's own path, renders the real Logo on the server and compiles NavPill's styles with Svelte.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';

const root = new URL('../', import.meta.url).pathname;
const read = (p: string) => readFileSync(root + p, 'utf8');
const svg = read('src/lib/assets/singularity.svg');
const disc = svg.match(/fill="(#[0-9a-fA-F]{6})"/)![1]!.toLowerCase();

// Components load compiled for the server; the logo's SVG loads as its path, as Vite serves it.
Bun.plugin({
	name: 'svelte-server',
	setup(b) {
		b.onLoad({ filter: /\.svelte$/ }, async (a) => ({
			contents: compile(await Bun.file(a.path).text(), { generate: 'server', filename: a.path }).js
				.code,
			loader: 'js'
		}));
		b.onLoad({ filter: /\.svg$/ }, (a) => ({
			contents: `export default ${JSON.stringify(a.path)};`,
			loader: 'js'
		}));
	}
});

/** The compiled .star rule of NavPill, scoped as the browser gets it. */
function star() {
	const css = compile(read('src/lib/NavPill.svelte'), {
		filename: 'NavPill.svelte',
		css: 'external'
	}).css!.code;
	const body = css.match(/(?:^|\n)\s*\.star\.svelte-[\w-]+\s*\{([^}]*)\}/)?.[1] ?? '';
	return (prop: string) => body.match(new RegExp(`(?:^|[\\s;])${prop}:\\s*([^;]+);`))?.[1]?.trim();
}

test("the logo's navy disc does not fill its square: the button must", () => {
	// The disc is the SVG's first shape, absolute moves and cubic curves only. A cubic lies inside
	// its points' hull, so the points' vertical span bounds the disc's: it stops short of the top
	// and the bottom of the square viewBox, and the page would show through there.
	const d = svg.match(/<path d="([^"]+)" fill="#1f2c4a"/i)![1]!;
	expect(new Set(d.match(/[A-Za-z]/g))).toEqual(new Set(['M', 'C', 'Z']));
	const ys = d
		.match(/-?\d+(\.\d+)?/g)!
		.map(Number)
		.filter((_, i) => i % 2 === 1);
	const [, vy, vw, vh] = svg
		.match(/viewBox="([^"]+)"/)![1]!
		.split(' ')
		.map(Number) as number[];
	expect(disc).toBe('#1f2c4a');
	expect(vw).toBe(vh);
	expect(Math.min(...ys)).toBeGreaterThan(vy! + 1);
	expect(Math.max(...ys)).toBeLessThan(vy! + vh! - 1);
});

test('the logo fills the button edge to edge, square', async () => {
	const Logo = (await import('../src/lib/Logo.svelte')).default;
	const { body } = render(Logo, { props: { size: '100%' } });
	expect(body).toMatch(/<img[^>]*singularity\.svg/);
	expect(body).toMatch(/style="[^"]*width: 100%;[^"]*height: 100%/);
	const pill = read('src/lib/NavPill.svelte');
	expect(pill).toMatch(/class="star radius-pill"[\s\S]*?<Logo size="100%" \/>/);
});

test('nothing light shows inside the gold ring', () => {
	const get = star();
	// The fill is a token (rule 34), and the token is the disc's own colour.
	expect(get('background')).toBe('var(--logo-disc)');
	const layout = read('src/routes/+layout.svelte');
	expect(layout.match(/--logo-disc:\s*(#[0-9a-fA-F]{6});/)?.[1]?.toLowerCase()).toBe(disc);
	expect(get('overflow')).toBe('hidden');
	// I-329: round by the global radius-pill class (G-353: no component writes a radius).
	expect(read('src/lib/NavPill.svelte')).toContain('class="star radius-pill"');
	expect(read('src/routes/+layout.svelte')).toMatch(
		/--radius-pill: 999px;[\s\S]*:global\(\.radius-pill\) \{\s*border-radius: var\(--radius-pill\);/
	);
	expect(get('border')).toBe('2px solid var(--amber)');
});

test('the button is never squeezed into an oval', () => {
	const get = star();
	expect(get('width')).toBeDefined();
	expect(get('width')).toBe(get('height'));
	expect(get('aspect-ratio')).toBe('1');
	expect(get('flex')).toBe('none');
});
