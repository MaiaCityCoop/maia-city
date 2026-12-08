// G (I-102) The Brain view: one view called Brain on the dashboard, in our style. Counts, then
// chips for memories, beliefs, journal, notes and handoffs, a list, and a memory's detail with its
// five readings, ties, the beliefs resting on it and its versions. v2 (I-114): what waits on a
// person is an agent's unanswered question, not every unanswered note. It only reads: brain.summary and
// brain.list (this intent) and Brain 1's brain.get; writes reach the brain through MCP. The tab and
// the open memory live in the URL (?v=brain&k=<kind>&m=<id>). The 3D graph is not part of this gate.
// v3 (I-145): the readings read as Mnemos reads them (0.00, and recalled n x), and the summary
// also counts the memories its questions are asked about.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { ada, useBrain } from '../test/helpers/brain';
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

const { run } = useBrain('view');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: undefined };

test('brain.summary counts the shared brain, and brain.list pages each kind', async () => {
	const a = await run('brain.capture', { text: 'Ship small steps', standing: true });
	await run('brain.capture', { text: 'The judge lives on live' });
	await run('brain.forget', { id: (await run('brain.capture', { text: 'A slip' })).memory });
	await run('brain.believe', { content: 'Small steps ship', verdict: 'hold', rests_on: a.memory });
	await run('brain.journal', { text: 'A quiet day.' });
	const asked = await run('brain.mail', { kind: 'question', text: 'Ship it today?' });
	await run('brain.mail', { kind: 'noticed', text: 'The tests got faster.' });
	await run('brain.mail', { text: 'Yes.', in_reply_to: asked.mail }, person);
	await run('brain.handoff', { project: 'maia', text: 'Next: the view.' });

	const s = await run('brain.summary');
	expect(s.memories).toEqual({
		active: 2,
		dormant: 0,
		archived: 1,
		standing: 1,
		lessons: 0,
		asked: 0
	});
	expect([s.beliefs, s.journal, s.notes, s.handoffs]).toEqual([1, 1, { total: 3, waiting: 0 }, 1]);
	expect(s.newest_at).not.toBeNull();

	const mem = await run('brain.list', { kind: 'memories', limit: 1 });
	expect(mem.items.map((m: Memory) => m.content)).toEqual(['The judge lives on live']);
	const rest = await run('brain.list', { kind: 'memories', limit: 1, cursor: mem.next });
	expect(rest.items.map((m: Memory) => m.content)).toEqual(['Ship small steps']);
	expect(rest.next).toBeNull();
	const standing = await run('brain.list', { kind: 'memories', filter: 'standing' });
	expect(standing.items.map((m: Memory) => m.id)).toEqual([a.memory]);
	const [belief] = (await run('brain.list', { kind: 'beliefs' })).items;
	expect(belief.rests_on).toEqual({ id: a.memory, content: 'Ship small steps' });
	const notes = (await run('brain.list', { kind: 'notes' })).items as Note[];
	expect(notes.filter((n) => n.waiting).map((n) => n.text)).toEqual([]);
	expect((await run('brain.list', { kind: 'handoffs' })).items[0].text).toBe('Next: the view.');
	expect((await run('brain.list', { kind: 'journal' })).items[0].text).toBe('A quiet day.');
	// Reading the view changes nothing: no access counted.
	const again = await run('brain.list', { kind: 'memories' });
	expect(again.items.every((m: Memory) => m.access_count === 0)).toBe(true);
});

const summary: Summary = {
	memories: { active: 7, dormant: 2, archived: 4, standing: 1, lessons: 0 },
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
	const m = { strength: 0.734, stability: 1.4, accessibility: -0.2, access_count: 12 };
	expect(readings(m as Memory, 4)).toEqual([
		['strength', '0.73'],
		['stability', '1.00'],
		['reach', '0.00'],
		['links', '4'],
		['recalled', '12×']
	]);
});

test('notes waiting on a person come first, newest first', () => {
	const n = (id: string, waiting: boolean, created_at: string) =>
		({ id, waiting, created_at, text: id }) as Note;
	const notes = [
		n('a', false, '2026-12-01'),
		n('b', false, '2026-12-02'),
		n('c', true, '2026-12-03'),
		n('d', true, '2026-12-04')
	];
	expect(waitingFirst(notes).map((x) => x.id)).toEqual(['d', 'c', 'b', 'a']);
});

test('the list asks for filter and sort only on memories, and pages by cursor', () => {
	expect(listInput('memories', 'standing', 'strongest', null)).toEqual({
		kind: 'memories',
		filter: 'standing',
		sort: 'strongest'
	});
	expect(listInput('beliefs', 'standing', 'strongest', '60')).toEqual({
		kind: 'beliefs',
		cursor: '60'
	});
});

test('the tab and the open memory come from the URL', () => {
	expect(readBrainRoute('?v=brain&k=journal&m=m1')).toEqual({ kind: 'journal', memory: 'm1' });
	expect(readBrainRoute('?v=brain&k=nonsense')).toEqual({ kind: 'memories', memory: null });
});

test('Brain is a view of its own, reached from its dashboard tile, and only reads', async () => {
	const page = readFileSync('src/routes/+page.svelte', 'utf8');
	expect(page).toMatch(/'brain'/);
	expect(page).toMatch(/<BrainView/);
	// I-154: no tab bar; its Dashboard tile comes from the app registry, admins only.
	const { appsFor } = await import('../src/lib/apps');
	expect(appsFor('admin').find((a) => a.view === 'brain')?.title).toBe('Brain');
	expect(appsFor('traveler').map((a) => a.view)).not.toContain('brain');
	const dash = readFileSync('src/lib/Dashboard.svelte', 'utf8');
	expect(dash).toMatch(/onclick=\{\(\) => onGo\(app\.view\)\}/);
	const view = ['src/lib/BrainView.svelte', 'src/lib/BrainDetail.svelte']
		.map((f) => readFileSync(f, 'utf8'))
		.join('\n');
	const called = [...view.matchAll(/op<[^>]*>\(\s*'([a-z_.]+)'/g)].map((m) => m[1]);
	expect(called.length).toBeGreaterThan(0);
	for (const name of called) expect(BRAIN_OPS as readonly string[]).toContain(name);
	expect(view).not.toMatch(/<(input|textarea|select)\b|contenteditable/);
	for (const part of ['link_list', 'versions', 'beliefs', 'readings('])
		expect(view).toContain(part);
});
