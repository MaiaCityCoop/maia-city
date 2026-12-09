// I-82: one logo, the singularity at the centre of the landing page, and a smaller nav pill.
// v2 (I-196): the top bar, and with it the logo, is the app shell's (src/lib/shell/Shell.svelte).
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(p, 'utf8');
const paths = (svg: string) => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);

test('the logo is the landing page mark, used wherever the brand shows', () => {
	const scene = read('src/lib/assets/dawn-scene.svg');
	const start = scene.indexOf('<g transform="translate(647.94 377.76)');
	const mark = scene.slice(start, scene.indexOf('</g>', start));
	expect(paths(read('src/lib/assets/singularity.svg'))).toEqual(paths(mark));
	expect(read('src/lib/Logo.svelte')).toContain('assets/singularity.svg');
	for (const f of ['lib/shell/Shell', 'lib/NavPill', 'lib/Waitlist', 'lib/MaiaChat']) {
		const src = read(`src/${f}.svelte`);
		expect(src).toContain('<Logo ');
		expect(src).not.toContain('M20 3 23.2 16.8');
	}
	expect(read('src/routes/+layout.svelte')).toContain('assets/singularity.svg');
});

test('the nav pill is a fifth smaller and still easy to tap', () => {
	const css = read('src/lib/NavPill.svelte').split('<style>')[1];
	const rule = (selector: string) =>
		css.slice(css.indexOf(`\t${selector} {`)).split('}')[0] as string;
	expect(rule('.star')).toContain('width: 3.68rem');
	expect(rule('.home,\n\t.me')).toContain('width: 2.75rem');
	expect(rule('.home,\n\t.me')).toContain('height: 2.75rem');
});
