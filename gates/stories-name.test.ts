// G (I-139) The app is called Stories, and every view in the nav has its Dashboard card. Samuel
// 2026-12-08: "Not content". Wherever a person or agent sees it, the stories app is 'Stories': the
// nav, the back button, the Dashboard card, the route (?v=stories; an old ?v=content link still
// lands there) and the MCP operations (stories.*; the content.* names stay as aliases for one
// release, each saying which name replaces it). The Dashboard has a card for every view the nav
// offers, so a new view cannot ship without one; the Stories card counts stories by column and the
// posts that are live.
// I-143: #325 landed as a merge commit, so this gate never activated; it is proposed again and
// lands through the pipeline with its own squash-merged PR.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ada, useBrain } from '../test/helpers/brain';
import { BACK } from '../src/lib/back';
import { COLUMNS } from '../src/lib/content';
import { readStoriesRoute } from '../src/lib/stories-view';
import { canonicalView } from '../src/lib/views';

const root = new URL('../', import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const markup = (src: string) =>
	src.includes('</script>')
		? src.slice(src.indexOf('</script>'), src.indexOf('<style>') >>> 0)
		: src;
const CONTENT = /\bContent\b/;

const { run } = useBrain('stories-name');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: undefined };

/** The nav's views and labels, read from the page: go({ v: 'x' })}>Label<. */
function navViews() {
	const page = markup(read('src/routes/+page.svelte'));
	const nav = page.slice(page.indexOf('<nav aria-label="Main">'), page.indexOf('</nav>'));
	return [...nav.matchAll(/go\(\{ v: '([a-z]+)' \}\)\}>\s*([^<]+?)\s*</g)].map((m) => ({
		view: m[1],
		label: m[2]
	}));
}

test('every view in the nav has its Dashboard card', () => {
	const views = navViews();
	expect(views.length).toBeGreaterThanOrEqual(6);
	const dashboard = read('src/lib/Dashboard.svelte');
	for (const { view } of views.filter((v) => v.view !== 'home'))
		expect(dashboard, `no Dashboard card for '${view}'`).toContain(`onGo('${view}')`);
});

test('the app is Stories in the nav, the back button, the card and the route', () => {
	expect(navViews()).toContainEqual({ view: 'stories', label: 'Stories' });
	for (const { label } of navViews()) expect(label).not.toMatch(CONTENT);
	expect(BACK).toHaveProperty('stories', 'Back to Stories');
	for (const label of Object.values(BACK)) expect(label).not.toMatch(CONTENT);
	const card = markup(read('src/lib/Dashboard.svelte'));
	expect(card).toMatch(/onclick=\{\(\) => onGo\('stories'\)\} aria-label="Open stories"/);
	expect(card).toMatch(/<span class="title">Stories<\/span>/);
	// The route, and an old link to the Content view, which lands on Stories.
	expect(readStoriesRoute('?v=stories&c=abc')).toEqual({ story: 'abc' });
	expect(readStoriesRoute('?v=content&c=abc')).toEqual({ story: 'abc' });
	expect(canonicalView('content')).toBe('stories');
	expect(canonicalView('stories')).toBe('stories');
	expect(canonicalView('brain')).toBe('brain');
});

test('no view shows the word Content to a person', () => {
	const files = readdirSync(join(root, 'src/lib'))
		.filter((f) => f.endsWith('.svelte'))
		.map((f) => `src/lib/${f}`)
		.concat('src/routes/+page.svelte');
	for (const f of files) {
		const m = markup(read(f)).replace(/<!--[\s\S]*?-->/g, '');
		const shown = [
			...[...m.matchAll(/>([^<>{}]*)</g)].map((x) => x[1]),
			...[...m.matchAll(/(?:aria-label|title|placeholder)="([^"]*)"/g)].map((x) => x[1])
		];
		for (const text of shown) expect(text, `${f} shows "${text.trim()}"`).not.toMatch(CONTENT);
	}
});

test('the MCP operations are stories.*; content.* are aliases for one release', async () => {
	const { ops } = await import('../api/ops');
	const stories = ops.filter((o) => o.name.startsWith('stories.'));
	const names = stories.map((o) => o.name).sort();
	for (const n of ['stories.stories', 'stories.story', 'stories.draft', 'stories.approve'])
		expect(names).toContain(n);
	for (const n of ['stories.publish', 'stories.reschedule', 'stories.cancel', 'stories.reconcile'])
		expect(names).toContain(n);
	for (const op of stories) {
		expect(op.description, op.name).not.toMatch(CONTENT);
		const alias = ops.find((o) => o.name === op.name.replace(/^stories\./, 'content.'));
		expect(alias, `content alias of ${op.name}`).toBeDefined();
		expect(alias!.description.startsWith(`Old name of ${op.name}`)).toBe(true);
		expect(alias!.run).toBe(op.run);
		expect(alias!.input).toBe(op.input);
		expect([alias!.kind, alias!.role]).toEqual([op.kind, op.role]);
	}
	expect(ops.filter((o) => o.name.startsWith('content.')).length).toBe(stories.length);
	// An alias runs the same op.
	await run('stories.create_story', { title: 'Through the new name' });
	await run('content.create_story', { title: 'Through the old name' });
	const viaNew = await run('stories.stories', {}, person);
	const viaOld = await run('content.stories', {}, person);
	expect(viaOld).toEqual(viaNew);
	expect(viaNew.stories.map((s: { title: string }) => s.title).sort()).toEqual([
		'Through the new name',
		'Through the old name'
	]);
});

test('the Stories card counts stories by column and the posts that are live', async () => {
	const { id: story } = await run('stories.create_story', { title: 'A day' });
	const { id: post } = await run('stories.draft', {
		story,
		platform: 'x',
		type: 'text',
		content: { text: 'One take' }
	});
	await run('stories.submit', { post });
	const s = await run('dashboard.summary', {}, person);
	expect(Object.keys(s.stories.columns)).toEqual([...COLUMNS]);
	// Two stories without posts (the alias test) and this one in Approval.
	expect(s.stories.columns.story).toBe(2);
	expect(s.stories.columns.approval).toBe(1);
	expect(s.stories.posted).toBe(0);
	const card = markup(read('src/lib/Dashboard.svelte'));
	expect(card).toMatch(/s\?\.stories\.columns\[c\]/);
	expect(card).toMatch(/s\?\.stories\.posted/);
});
