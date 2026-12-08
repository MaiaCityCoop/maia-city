// G (I-145) The Brain view is Mnemos's notebook: a rail with the brain's state and its rooms
// (Log, Memories, Shared, Beliefs, Questions, Journal, Notes, Hours, Settings) with counts and
// 'Open the mind'; a middle list with the filter tabs All, Lessons, Standing, Asked about and Gone
// quiet, an order and a count, rows of date, kind and 'recalled n x' over the words; and a pane
// beside it that draws the open memory as the herbarium's specimen, every part a measure: the
// shell is strength, the nucleolus stability, the corona accessibility, one ring per doubling of
// its recalls, a spine per link (barred supports, barbed contradicts), a stalk to the lesson it was
// distilled into, dashed and hollow when it has gone quiet. Then its readings, date and author, and
// Tied to, In its hours and See it in the mind. On a phone one pane shows at a time. It only reads,
// takes no input, and its view is loaded only when opened.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { ada, useBrain } from '../test/helpers/brain';
import * as b from '../src/lib/brain';
import * as sp from '../src/lib/brain-specimen';

const { run, sql } = useBrain('notebook');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: undefined };
const read = (f: string) => readFileSync(f, 'utf8');

const mem = (extra: Partial<sp.SpecimenMemory> = {}): sp.SpecimenMemory => ({
	id: 'm1',
	lesson: false,
	state: 'active',
	strength: 0.5,
	stability: 0.4,
	accessibility: 0.6,
	access_count: 0,
	...extra
});
const tie = (relation: string, weight: number, id = relation + weight): sp.SpecimenLink => ({
	id,
	relation,
	weight,
	direction: 'out'
});

test('every part of the specimen is a measure', () => {
	const rings = [0, 1, 3, 7, 1000].map((n) => sp.shapeOf(mem({ access_count: n }), []).rings);
	expect(rings).toEqual([0, 1, 2, 3, 9]);
	const s = sp.shapeOf(mem({ strength: 0.75, stability: 1, accessibility: 0.5 }), []);
	expect(s.granules).toBe(210);
	expect(s.nucleolus).toBeCloseTo(0.09, 5);
	expect(s.corona).toBeCloseTo(0.725, 5);
	expect(s.round).toBe(false);
	expect(s.dashed).toBe(false);
	expect(sp.shapeOf(mem({ lesson: true }), []).round).toBe(true);
	const quiet = sp.shapeOf(mem({ state: 'dormant' }), []);
	expect([quiet.dashed, quiet.corona]).toEqual([true, 0]);
	// a stronger memory has the bigger shell; strength is its radius
	expect(sp.shapeOf(mem({ strength: 0.9 }), []).shell).toBeGreaterThan(
		sp.shapeOf(mem({ strength: 0.3 }), []).shell
	);
});

test('a spine per link, barred where it supports, barbed where it contradicts, and the stalk', () => {
	const links = [
		tie('supports', 0.9),
		tie('contradicts', 0.2),
		tie('co_activated', 0.5),
		tie('elaborates', 0.4),
		{ ...tie('distilled_into', 0.8, 'lesson'), partner: mem({ id: 'lesson', lesson: true }) }
	];
	const s = sp.shapeOf(mem(), links);
	expect(s.spines.map((x) => x.mark)).toEqual(['barbed', 'barred', 'plain', 'plain']);
	expect(s.spines.find((x) => x.mark === 'barred')!.length).toBeCloseTo(0.32 + 0.95 * 0.9, 5);
	// evenly spaced: the symmetry is the link count
	const angles = s.spines.map((x) => x.angle).sort((p, q) => p - q);
	const gaps = angles.slice(1).map((a, i) => a - angles[i]);
	for (const g of gaps) expect(g).toBeCloseTo((2 * Math.PI) / 4, 5);
	expect(s.stalks.map((x) => x.id)).toEqual(['lesson']);
	// at most the strongest 64 links are drawn as spines
	const many = Array.from({ length: 80 }, (_, i) => tie('co_activated', i / 80, `t${i}`));
	expect(sp.shapeOf(mem(), many).spines).toHaveLength(64);
	// the same memory always takes the same shape
	expect(sp.shapeOf(mem(), links)).toEqual(sp.shapeOf(mem(), links));
});

test('the rooms, the filters and a row read as Mnemos reads them', () => {
	expect(b.ROOMS.map((r) => b.ROOM_LABEL[r])).toEqual([
		'Log',
		'Memories',
		'Shared',
		'Beliefs',
		'Questions',
		'Journal',
		'Notes',
		'Hours',
		'Settings'
	]);
	expect(b.FILTERS.map((f) => b.FILTER_LABEL[f])).toEqual([
		'All',
		'Lessons',
		'Standing',
		'Asked about',
		'Gone quiet'
	]);
	const m = {
		created_at: '2026-10-30T09:20:00Z',
		lesson: true,
		standing: false,
		asked: true,
		state: 'active',
		access_count: 2
	} as b.Memory;
	expect(b.rowMeta(m)).toEqual(['Oct 30', 'a lesson', 'asked about', 'recalled 2×']);
	expect(b.rowMeta({ ...m, lesson: false, asked: false, access_count: 0 })).toEqual(['Oct 30']);
	expect(b.countLine(3, 56)).toBe('3 of 56');
	expect(b.countLine(56, 56)).toBe('56 memories');
});

test('Asked about, the orders and the open memory come from the brain, and reading changes nothing', async () => {
	const a = (await run('brain.capture', { text: 'Pin the clock in time-zone tests' })).memory;
	const lesson = (await run('brain.capture', { text: 'A data source clock is a claim' })).memory;
	await sql(`UPDATE brain_memory SET lesson = true, strength = 0.9 WHERE id = $1`, [lesson]);
	await sql(
		`INSERT INTO brain_link (source_id, target_id, relation, strength, formed_by)
		 VALUES ($1, $2, 'distilled_into', 0.8, 'encoding')`,
		[a, lesson]
	);
	await sql(
		`INSERT INTO brain_question (kind, target_id, prompt) VALUES ('lesson', $1, 'What did it teach?')`,
		[a]
	);
	await sql(`INSERT INTO brain_reinforcement (session, memory_id) VALUES ('s-old', $1)`, [a]);

	const asked = (await run('brain.list', { kind: 'memories', filter: 'asked' }, person)).items;
	expect(asked.map((m: b.Memory) => [m.id, m.asked])).toEqual([[a, true]]);
	const oldest = (await run('brain.list', { kind: 'memories', sort: 'oldest' }, person)).items;
	expect(oldest[0].id).toBe(a);
	const easiest = await run('brain.list', { kind: 'memories', sort: 'easiest' }, person);
	expect(easiest.items).toHaveLength(2);

	const before = await sql(`SELECT access_count, strength FROM brain_memory WHERE id = $1`, [a]);
	const d = (await run('brain.get', { id: a }, person)) as b.MemoryDetail;
	const stalk = d.link_list.find((l) => l.relation === 'distilled_into')!;
	expect(stalk).toMatchObject({ id: lesson, lesson: true, strength: 0.9, state: 'active' });
	expect(d.hours.map((h) => h.session)).toEqual(['s-old']);
	expect(await sql(`SELECT access_count, strength FROM brain_memory WHERE id = $1`, [a])).toEqual(
		before
	);
});

test('three panes: the rail with its rooms, the list, the pane with the specimen; one at a time on a phone', () => {
	const view = read('src/lib/BrainView.svelte');
	const pane = read('src/lib/BrainDetail.svelte');
	const drawn = read('src/lib/BrainSpecimen.svelte');
	expect(view).toMatch(/class="rail"/);
	expect(view).toMatch(/\{#each b\.ROOMS as r/);
	expect(view).toContain('Open the mind');
	expect(view).toMatch(/class="list"/);
	expect(view).toMatch(/\{#each b\.FILTERS as f/);
	expect(view).toMatch(/b\.countLine\(/);
	expect(view).toMatch(/<BrainDetail/);
	expect(view).toMatch(/@media \(max-width: 759px\)/);
	expect(pane).toMatch(/<BrainSpecimen/);
	for (const part of ['Tied to', 'In its hours', 'See it in the mind', 'How to read the figure'])
		expect(pane).toContain(part);
	expect(drawn).toMatch(/shapeOf\(/);
	expect(drawn).toMatch(/<canvas/);
	for (const f of [view, pane, drawn])
		expect(f).not.toMatch(/<(input|textarea|select)\b|contenteditable/);
	// the view is its own chunk: the first load does not carry it
	const page = read('src/routes/+page.svelte');
	expect(page).not.toMatch(/import BrainView from/);
	expect(page).toMatch(/import\('#lib\/BrainView\.svelte'\)/);
});
