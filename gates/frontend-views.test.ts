// I-327 (I-312 slice 2): the board, intent, story and flow views use slice 1's foundation: the
// data layer (src/lib/data.svelte.ts: query, action, <Async>), the formatter (src/lib/format.ts)
// and the tokens and primitives in +layout.svelte. Their files are at 0 on G-353's measure
// (gates/arch/frontend-copies.ts). The two kanban views draw one <KanbanBoard>; the lists of
// intents that point to an intent draw one <IntentRefs>.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const lib = (name: string) => `src/lib/${name}.svelte`;
const VIEWS = [
	'IntentBoard',
	'StoriesView',
	'StoryPage',
	'IntentDetail',
	'TraceItem',
	'Journey',
	'Flows',
	'FlowLane',
	'Inbox',
	'Dashboard'
];
const SHARED = ['KanbanBoard', 'IntentRefs'];
const script = (t: string) => t.slice(0, t.indexOf('</script>'));
const markup = (t: string) => {
	const end = t.indexOf('<style');
	return t.slice(t.indexOf('</script>'), end < 0 ? undefined : end);
};
const style = (t: string) => {
	const at = t.indexOf('<style');
	return at < 0 ? '' : t.slice(at);
};

test("this slice's files are at 0 on G-353's measure", () => {
	const r = spawnSync(process.execPath, ['gates/arch/frontend-copies.ts'], { encoding: 'utf8' });
	expect(r.status).toBe(0);
	const listed = r.stderr.split('\n').map((l) => l.split(':')[0]);
	const slice = [...VIEWS, ...SHARED].map(lib);
	expect(listed.filter((f) => slice.includes(f))).toEqual([]);
});

test('views load through the data layer: no hand-written loads, no polling loops', () => {
	for (const v of VIEWS) {
		const t = script(read(lib(v)));
		// a load is a query(); a change is an action(); neither is caught by hand
		expect({ v, seeded: /seededFetch/.test(t) }).toEqual({ v, seeded: false });
		expect({ v, interval: /setInterval\(/.test(t) }).toEqual({ v, interval: false });
		expect({ v, caught: /\berrorText\b/.test(t) }).toEqual({ v, caught: false });
		expect({ v, opThen: /\bop<[^>]*>\([^)]*\)\s*\.then\(/.test(t) }).toEqual({
			v,
			opThen: false
		});
	}
	// the views that read a query draw it the one way
	for (const v of ['StoriesView', 'StoryPage', 'IntentDetail', 'Flows', 'Inbox', 'Dashboard'])
		expect({ v, query: /\bquery\(/.test(read(lib(v))) }).toEqual({ v, query: true });
});

test('the intent board and the story board draw one <KanbanBoard>', () => {
	const kanban = read(lib('KanbanBoard'));
	expect(kanban).toContain('<div');
	expect(style(kanban)).toMatch(/grid-template-columns/);
	expect(style(kanban)).toMatch(/scroll-snap-type: x mandatory/);
	for (const v of ['IntentBoard', 'StoriesView']) {
		const t = read(lib(v));
		expect(script(t)).toMatch(/import KanbanBoard from '\.\/KanbanBoard\.svelte'/);
		expect(markup(t)).toMatch(/<KanbanBoard\b/);
		// the grid, the columns and the cards are KanbanBoard's, not drawn again here
		expect({ v, grid: /grid-template-columns|scroll-snap/.test(style(t)) }).toEqual({
			v,
			grid: false
		});
	}
});

test('lists of intents that point to an intent draw one <IntentRefs>', () => {
	const refs = read(lib('IntentRefs'));
	expect(markup(refs)).toMatch(/onclick=\{\(\) => onIntent\(/);
	for (const v of ['IntentDetail', 'IntentBoard']) {
		const t = read(lib(v));
		expect(script(t)).toMatch(/import IntentRefs from '\.\/IntentRefs\.svelte'/);
		expect(markup(t)).toMatch(/<IntentRefs\b/);
	}
});
