// I-196 One app shell. Samuel 2026-12-09: the top bar always shows the logo and the route's
// title (home is Maia City, Stories is Stories), no description, no uppercase metadata, no live
// badge; the views' own page headers go. One left and one right aside for sub-nav, tabs and
// metadata, the same style and logic everywhere, slide-in drawers on phone and tablet opened from
// the bottom left and right; and the bottom row (back, the aside buttons, the pill) is one slot.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { APPS, OTHER_TITLES, routeTitle } from '../src/lib/apps';

const read = (f: string) => readFileSync(f, 'utf8');
const markup = (src: string) =>
	src.includes('</script>')
		? src.slice(src.indexOf('</script>'), src.indexOf('<style>') >>> 0)
		: src;
const page = read('src/routes/+page.svelte');

/** Every .svelte file under src/lib, with its path. */
const svelteFiles = (dir: string): string[] =>
	readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? svelteFiles(p) : p.endsWith('.svelte') ? [p] : [];
	});

/** The views the page shows, and the detail pages they open. */
const VIEWS = [
	'Dashboard',
	'IntentBoard',
	'IntentDetail',
	'GateLibrary',
	'GateView',
	'ResourceLibrary',
	'ResourceView',
	'BrainView',
	'StoriesView',
	'StoryPage',
	'Members',
	'Inbox',
	'Automations',
	'Membership',
	'GameScreen',
	'Journey'
];
/** Their heading is the state being told (a level, a standing, a greeting), not the page's name. */
const TOLD = ['Journey', 'Membership', 'GameScreen'];
/** Views whose title is a record's name, handed to the top bar. */
const DETAILS = ['IntentDetail', 'GateView', 'ResourceView', 'StoryPage', 'GateLibrary'];
/** Views with content beside their centre. */
const SIDED = ['BrainView', 'GateView', 'IntentDetail', 'ResourceView'];

test('the top bar is the logo and the route title from the registry, nothing else', () => {
	expect(routeTitle('home')).toBe('Maia City');
	expect(routeTitle('stories')).toBe('Stories');
	expect(routeTitle('gates')).toBe('Skills');
	expect(routeTitle('no-such-view')).toBe('Maia City');
	for (const a of APPS) expect(routeTitle(a.view)).toBe(a.title);
	for (const [v, t] of Object.entries(OTHER_TITLES)) expect(routeTitle(v)).toBe(t);
	const shown = markup(page);
	const header = shown.slice(shown.indexOf('<header>'), shown.indexOf('</header>') + 9);
	expect(header.replace(/\s+/g, ' ')).toBe(
		'<header> <h1><Logo size="2rem" /> {title}</h1> </header>'
	);
	expect(page).toMatch(/const title = \$derived\(shell\.title \?\? routeTitle\(view\)\);/);
	// No environment badge: the environment is in the account menu.
	expect(page).not.toMatch(/ENV_NAME|class="env/);
});

test('no view draws its own page heading, eyebrow or lede', () => {
	for (const v of VIEWS) {
		const shown = markup(read(`src/lib/${v}.svelte`));
		expect(shown, v).not.toMatch(/<h1\b/);
		expect(shown, v).not.toMatch(/<p class="eyebrow"/);
		expect(shown, v).not.toMatch(/class="hero"/);
		expect(shown, v).not.toMatch(/class="(house|sub)"/);
		if (!TOLD.includes(v)) expect(shown, v).not.toMatch(/<h2\b/);
	}
	for (const v of DETAILS)
		expect(read(`src/lib/${v}.svelte`), v).toMatch(/useShell\(\(\) => \(\{[^]*?title:/);
});

test('asides only through the shell: columns when wide, drawers on phone and tablet', () => {
	for (const f of svelteFiles('src/lib')) {
		if (f.startsWith(join('src/lib', 'shell'))) continue;
		expect(markup(read(f)), f).not.toMatch(/<aside\b/);
	}
	const shell = read('src/lib/shell/Shell.svelte');
	expect(markup(shell)).toMatch(/<aside\s+id="aside-left"[^>]*>\s*\{@render shell\.left\(\)\}/);
	expect(markup(shell)).toMatch(/<aside\s+id="aside-right"[^>]*>\s*\{@render shell\.right\(\)\}/);
	// Escape and a tap outside close a drawer.
	expect(shell).toMatch(/e\.key === 'Escape'\) shell\.open = null/);
	expect(shell).toMatch(/class="scrim"[^>]*onclick=\{\(\) => \(shell\.open = null\)\}/);
	const css = shell.split('<style>')[1];
	expect(css).toMatch(
		/@media \(min-width: 1100px\)[^]*grid-template-columns: 15rem minmax\(0, 1fr\) 22rem/
	);
	expect(css).toMatch(
		/@media \(max-width: 1099\.98px\)[^]*position: fixed[^]*translateX\(-105%\)[^]*translateX\(105%\)/
	);
	for (const v of SIDED) {
		const src = read(`src/lib/${v}.svelte`);
		expect(src, v).toMatch(/useShell\(\(\) => \(\{[^]*?(left|right):/);
		// ...and draws it in a snippet of its own markup, which the shell renders in the aside.
		expect(src, v).toMatch(/\{#snippet \w+\(\)\}/);
	}
});

test('one bottom bar: back, the left button, the pill, the right button', () => {
	const bar = read('src/lib/shell/BottomBar.svelte');
	const shown = markup(bar);
	const order = [
		'{@render shell.back()}',
		"onclick={() => toggle('left')}",
		'{@render centre()}',
		"onclick={() => toggle('right')}"
	].map((s) => shown.indexOf(s));
	expect(order.every((i) => i > -1)).toBe(true);
	expect([...order].sort((a, b) => a - b)).toEqual(order);
	// The aside buttons are for narrow screens, where the asides are drawers.
	expect(bar.split('<style>')[1]).toMatch(
		/@media \(min-width: 1100px\) \{\s*\.side \{\s*display: none;/
	);
	// The page hands the shell the pill as the bar's centre, once.
	expect(page.match(/<Shell\b/g)).toHaveLength(1);
	expect(page).toMatch(/\{#snippet centre\(\)\}[^]*<NavPill\b[^]*\{\/snippet\}\s*<\/Shell>/);
	// A view's back button is handed to the bar, never drawn where the view stands.
	for (const f of svelteFiles('src/lib')) {
		const src = markup(read(f));
		for (const m of src.matchAll(/<BackButton\b/g)) {
			const before = src.slice(0, m.index);
			expect(before.lastIndexOf('{#snippet back()}'), f).toBeGreaterThan(
				before.lastIndexOf('{/snippet}')
			);
		}
	}
});
