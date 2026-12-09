// G (I-145) The Brain view is Mnemos's notebook: a rail with the brain's state and its rooms
// (Log, Memories, Shared, Beliefs, Questions, Journal, Notes, Hours, Settings) with counts and
// 'Open the mind'; a middle list with the filter tabs All, Lessons, Standing, Asked about and Gone
// quiet, an order and a count, rows of date, kind and 'recalled n x' over the words; and a pane
// beside it with the open memory's date and words (no drawn figure since I-168), its readings,
// date and author, and Tied to, In its hours and See it in the mind. On a phone one pane shows at
// a time. It only reads, takes no input, and its view is loaded only when opened.
import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { ada, useBrain } from '../test/helpers/brain';
import * as b from '../src/lib/brain';

const { run, sql } = useBrain('notebook');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: undefined };
const read = (f: string) => readFileSync(f, 'utf8');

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

// v2 (I-196): the rail is the app shell's left aside (rooms, which memories with their counts, the
// order, the state, upkeep and the way to the mind) and the open memory its right aside; on a phone
// both are drawers, and opening a memory slides its aside in.
test('three panes: the rail with its rooms, the list, the pane with the memory; one at a time on a phone', () => {
	const view = read('src/lib/BrainView.svelte');
	const pane = read('src/lib/BrainDetail.svelte');
	expect(view).toMatch(/left: rail,/);
	expect(view).toMatch(/right: memory \? pane : undefined/);
	expect(view).toMatch(/items=\{b\.ROOMS\.map\(/);
	expect(view).toContain('Open the mind');
	expect(view).toMatch(/class="list"/);
	expect(view).toMatch(/items=\{b\.FILTERS\.map\(/);
	expect(view).toMatch(/count: b\.filterCount\(s, f\)/);
	expect(view).toMatch(/if \(memory\) reveal\('right'\)/);
	expect(view).toMatch(/<BrainDetail/);
	expect(view).toMatch(/@media \(max-width: 759px\)/);
	for (const part of ['Tied to', 'In its hours', 'See it in the mind'])
		expect(pane).toContain(part);
	for (const f of [view, pane]) expect(f).not.toMatch(/<(input|textarea|select)\b|contenteditable/);
	// the view is its own chunk: the first load does not carry it
	const page = read('src/routes/+page.svelte');
	expect(page).not.toMatch(/import BrainView from/);
	expect(page).toMatch(/import\('#lib\/BrainView\.svelte'\)/);
});

test('the memory card opens with its date, then its words, and draws no figure (I-168)', () => {
	const pane = read('src/lib/BrainDetail.svelte');
	expect(pane).not.toMatch(/BrainSpecimen|brain-specimen|<canvas|How to read the figure/);
	const markup = pane.slice(pane.indexOf('</script>'));
	const date = markup.indexOf('b.rowMeta(');
	const words = markup.indexOf('class="words"');
	expect(date).toBeGreaterThan(-1);
	expect(words).toBeGreaterThan(date);
	// nothing but the header and an error line stands between the date and the words; the
	// header's buttons draw their arrows with Icon (I-184), which is no figure
	expect(markup.slice(date, words)).not.toMatch(/<(?!Icon\b)[A-Z]\w*[\s/>]/);
	// the drawing code only the card used is deleted
	for (const f of ['src/lib/BrainSpecimen.svelte', 'src/lib/brain-specimen.ts'])
		expect(existsSync(f)).toBe(false);
});
