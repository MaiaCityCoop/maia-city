// G (I-127) The Content view: a story board with progress bars and approval. Decided with Samuel
// on I-125: an admin-only view 'Content' runs STORIES in the columns Story, Derive, Approval,
// Scheduled, Publishing, Posted; a story sits in the column of its least advanced post with a
// line for how many of its posts are past that step, and failures show on the card. A story's page
// lists its posts with a preview, platform and type, state, planned time, link and failure. The
// only thing a person does there is approve: one post, or all posts waiting for approval, with
// buttons and no input fields. It reads content.stories and content.story (I-126's contract),
// loads as its own chunk when opened, and fits a phone like the intent board.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ada, useBrain } from '../test/helpers/brain';
import * as v from '../src/lib/content-view';
import { COLUMNS } from '../src/lib/content';

const root = new URL('../', import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const markup = (src: string) => src.slice(src.indexOf('</script>'), src.indexOf('<style>'));
const style = (src: string) => src.slice(src.indexOf('<style>'));

const { run } = useBrain('content-board');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: undefined };

test('the board has the six columns in order, each named', () => {
	expect([...COLUMNS]).toEqual([
		'story',
		'derive',
		'approval',
		'scheduled',
		'publishing',
		'posted'
	]);
	expect(COLUMNS.map((c) => v.COLUMN_LABEL[c])).toEqual([
		'Story',
		'Derive',
		'Approval',
		'Scheduled',
		'Publishing',
		'Posted'
	]);
});

test('a story card sits in its column with a line for its posts past that step', async () => {
	const { id } = await run('content.create_story', { title: 'Day 1: this happened' });
	const draft = (text: string) =>
		run('content.draft', { story: id, platform: 'x', type: 'text', content: { text } });
	const a = await draft('First take');
	const b = await draft('Second take');
	await run('content.submit', { post: b.id });

	const { stories } = await run('content.stories', {}, person);
	const cols = v.byColumn(stories);
	expect(Object.keys(cols)).toEqual([...COLUMNS]);
	const card = cols.derive.find((s: v.StoryCard) => s.id === id)!;
	expect(card.progress).toEqual({ done: 1, total: 2 });
	expect(v.line(card)).toBe(0.5);
	expect(v.line({ ...card, progress: { done: 0, total: 0 } })).toBe(0);
	expect(v.failures({ ...card, failed: 2 })).toBe('2 failed');
	expect(v.failures(card)).toBe('');

	// The story's page: what each post would say, and which posts wait for a person.
	await run('content.submit', { post: a.id });
	const story = await run('content.story', { story: id }, person);
	expect(story.posts.map(v.preview).sort()).toEqual(['First take', 'Second take']);
	expect(v.waiting(story.posts).length).toBe(2);
	expect(await run('content.approve', { story: id }, person)).toEqual({ approved: 2 });
	const after = await run('content.story', { story: id }, person);
	expect(v.waiting(after.posts)).toEqual([]);
	expect(after.column).toBe('scheduled');
});

test('a preview shows a thread, a title and media plainly', () => {
	const post = (content: object) => ({ content }) as v.Post;
	expect(v.preview(post({ parts: ['One', 'Two', 'Three'] }))).toBe('One (+2 more parts)');
	expect(v.preview(post({ title: 'A video', text: 'About it' }))).toBe('A video');
	expect(v.preview(post({ media: [{ kind: 'image', alt: 'A cat' }] }))).toBe('Image: A cat');
	expect(v.preview(post({}))).toBe('(empty)');
});

test('the route keeps the open story in the URL', () => {
	expect(v.readContentRoute('?v=content&c=abc')).toEqual({ story: 'abc' });
	expect(v.readContentRoute('?v=content')).toEqual({ story: null });
	const page = read('src/routes/+page.svelte');
	expect(page).toMatch(/'content'/);
	expect(markup(page)).toMatch(/go\(\{ v: 'content' \}\)\}>\s*Content\s*</);
});

test('the view reads two ops and writes only approve, by buttons, no input fields', () => {
	const files = ['src/lib/ContentView.svelte', 'src/lib/ContentStory.svelte'].map(read);
	const ops = files.flatMap((f) => [...f.matchAll(/op<[^>]*>\(\s*'([a-z_.]+)'/g)].map((m) => m[1]));
	expect([...new Set(ops)].sort()).toEqual(['content.approve', 'content.stories', 'content.story']);
	for (const f of files) expect(f).not.toMatch(/<(input|textarea|select)\b|contenteditable/);
	const story = markup(files[1]);
	expect(story).toMatch(/<button[^>]*onclick=\{\(\) => approve\(\{ post: p\.id \}\)\}/);
	expect(story).toMatch(/<button[^>]*onclick=\{\(\) => approve\(\{ story: id \}\)\}/);
	expect(markup(files[0])).toMatch(/<ProgressBar[^>]*value=\{v\.line\(/);
});

test('the view is fetched only when opened and fits a phone like the intent board', () => {
	const page = read('src/routes/+page.svelte');
	expect(page).toMatch(/import\('#lib\/ContentView\.svelte'\)/);
	expect(page).not.toMatch(/import \w+ from '#lib\/ContentView\.svelte'/);
	const board = style(read('src/lib/ContentView.svelte'));
	expect(board).toMatch(
		/@media \(max-width: 760px\)[\s\S]*grid-template-columns: repeat\(6, 85vw\)/
	);
	expect(board).toMatch(/scroll-snap-type: x mandatory/);
	expect(read('e2e/board.spec.ts')).toContain("await noSideways('Content');");
});
