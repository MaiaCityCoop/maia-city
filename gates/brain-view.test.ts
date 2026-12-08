// G (I-102) The Brain view: one view called Brain on the dashboard, in our style. Stats, then
// chips for memories, beliefs, journal, notes and handoffs, a list, and a memory's detail with its
// five readings, ties, the beliefs resting on it and its versions. It only reads: brain.summary,
// brain.list and brain.get; writes reach the brain through MCP. The tab and the open memory live in
// the URL (?v=brain&k=<kind>&m=<id>). The 3D graph comes later and is not part of this gate.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
	BRAIN_OPS,
	KINDS,
	kindCount,
	listInput,
	readBrainRoute,
	readings,
	waitingFirst,
	type Memory,
	type Note,
	type Summary
} from '../src/lib/brain';

const summary: Summary = {
	memories: { active: 7, dormant: 2, archived: 4, standing: 1 },
	links: 11,
	beliefs: 3,
	journal: 5,
	notes: { total: 6, waiting: 2 },
	handoffs: 1,
	newest_at: '2026-12-08T06:00:00.000Z',
	last_cycle_at: null
};

test('chips count what the summary holds; archived memories are not counted', () => {
	expect(KINDS).toEqual(['memories', 'beliefs', 'journal', 'notes', 'handoffs']);
	expect(KINDS.map((k) => kindCount(summary, k))).toEqual([9, 3, 5, 6, 1]);
	expect(kindCount(null, 'memories')).toBe(0);
});

test('a memory reads as five fixed measurements', () => {
	const m = { strength: 0.734, stability: 1.4, accessibility: -0.2, links: 4, recalls: 12 };
	expect(readings(m as Memory)).toEqual([
		['strength', '73%'],
		['stability', '100%'],
		['reach', '0%'],
		['links', '4'],
		['recalled', '12']
	]);
});

test('notes waiting on a person come first, newest first', () => {
	const n = (id: string, from: 'agent' | 'person', at: string, reply_to: string | null = null) =>
		({ id, from, at, reply_to, text: id }) as Note;
	const notes = [
		n('a', 'agent', '2026-12-01'),
		n('b', 'person', '2026-12-02', 'a'),
		n('c', 'agent', '2026-12-03'),
		n('d', 'agent', '2026-12-04')
	];
	expect(waitingFirst(notes).map((x) => x.id)).toEqual(['d', 'c', 'b', 'a']);
});

test('the list asks for filter and sort only on memories, and pages by cursor', () => {
	expect(listInput('memories', 'standing', 'strongest', null)).toEqual({
		kind: 'memories',
		filter: 'standing',
		sort: 'strongest'
	});
	expect(listInput('beliefs', 'standing', 'strongest', 'c1')).toEqual({
		kind: 'beliefs',
		before: 'c1'
	});
});

test('the tab and the open memory come from the URL', () => {
	expect(readBrainRoute('?v=brain&k=journal&m=m1')).toEqual({ kind: 'journal', memory: 'm1' });
	expect(readBrainRoute('?v=brain&k=nonsense')).toEqual({ kind: 'memories', memory: null });
});

test('Brain is a view of its own, reached from the nav and a dashboard card, and only reads', () => {
	const page = readFileSync('src/routes/+page.svelte', 'utf8');
	expect(page).toMatch(/'brain'/);
	expect(page).toMatch(/go\(\{ v: 'brain' \}\)\}>Brain</);
	expect(page).toMatch(/<BrainView/);
	const dash = readFileSync('src/lib/Dashboard.svelte', 'utf8');
	expect(dash).toMatch(/onclick=\{\(\) => onGo\('brain'\)\}/);
	const view = ['src/lib/BrainView.svelte', 'src/lib/BrainDetail.svelte']
		.map((f) => readFileSync(f, 'utf8'))
		.join('\n');
	const called = [...view.matchAll(/op<[^>]*>\('([a-z_.]+)'/g)].map((m) => m[1]);
	expect(called.length).toBeGreaterThan(0);
	for (const name of called) expect(BRAIN_OPS as readonly string[]).toContain(name);
	expect(view).not.toMatch(/<(input|textarea|select)\b|contenteditable/);
	for (const part of ['link_list', 'versions', 'beliefs', 'readings('])
		expect(view).toContain(part);
});
