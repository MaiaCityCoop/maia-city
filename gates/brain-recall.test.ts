// G (I-97) Honest returns. Recall finds memories by their words in the one shared brain; only the
// memories actually returned are reinforced, at most once per session; a dormant memory a cue
// finds wakes; archived ones never come back by words; memories returned together are linked
// co_activated, never supports; reinforcing writes no version and keeps existing link strengths.
// (I-112: the pair shares one distinctive word only, so capture does not link them first.)
// Spec brain-engine.md sections 4.3, 5 and 15, "Reinforcement" and "Quiet and faded memories".
import { expect, test } from 'bun:test';
import { reconsolidate } from '../api/brain/laws';
import { bob, useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('recall');
const row = async (id: string) => (await sql('SELECT * FROM brain_memory WHERE id = $1', [id]))[0];
const ids = (r: { items: { id: string }[] }) => r.items.map((i) => i.id);

test('the reconsolidation law', () => {
	const m = { strength: 0.5, stability: 0.1, accessibility: 0.3, reconsolidation_count: 0 };
	const out = reconsolidate(m, 0);
	expect(out.strength).toBeCloseTo(0.55, 6);
	expect(out.stability).toBeCloseTo(0.1 + Math.min(0.03, 0.01 * (1 + Math.log(2) * 0.5)), 6);
	expect(out.accessibility).toBe(0.8);
	expect(out.reconsolidation_count).toBe(1);
	expect(reconsolidate({ ...m, strength: 0.99, stability: 0.99 }, 50)).toMatchObject({
		strength: 1,
		stability: 1
	});
});

test('only returned memories are reinforced, once per session', async () => {
	const shown = (await run('brain.capture', { text: 'Porcelain shrinks about fourteen percent' }))
		.memory;
	const hidden = (await run('brain.capture', { text: 'Stoneware is forgiving on the wheel' }))
		.memory;
	const r = await run('brain.recall', { query: 'porcelain shrinks' });
	expect(ids(r)).toEqual([shown]);
	const once = await row(shown);
	expect(once.access_count).toBe(1);
	expect((await row(hidden)).access_count).toBe(0);
	await run('brain.recall', { query: 'porcelain shrinks' });
	await run('brain.get', { id: shown });
	expect((await row(shown)).access_count).toBe(1);
	expect((await row(shown)).strength).toBe(once.strength);
	// Another session reinforces once more.
	await run('brain.recall', { query: 'porcelain shrinks' }, bob);
	expect((await row(shown)).access_count).toBe(2);
	const v = await sql('SELECT count(*)::int AS n FROM brain_version WHERE memory_id = $1', [shown]);
	expect(v[0].n).toBe(0);
});

test('a dormant memory a cue finds wakes; an archived one stays away', async () => {
	const dormant = (await run('brain.capture', { text: 'Raku cools in sawdust smoke' })).memory;
	const faded = (await run('brain.capture', { text: 'Raku glaze crackles on cooling' })).memory;
	await sql(`UPDATE brain_memory SET state = 'dormant', accessibility = 0.03 WHERE id = $1`, [
		dormant
	]);
	await sql(`UPDATE brain_memory SET state = 'archived', archive_reason = 'decay' WHERE id = $1`, [
		faded
	]);
	const r = await run('brain.recall', { query: 'raku cooling smoke crackles' }, bob);
	expect(ids(r)).toEqual([dormant]);
	const w = await row(dormant);
	expect(w.state).toBe('active');
	expect(w.accessibility).toBe(0.8);
});

test('memories returned together are linked co_activated, and existing links only grow', async () => {
	const a = (await run('brain.capture', { text: 'Celadon glaze needs reduction firing' })).memory;
	const b = (await run('brain.capture', { text: 'Reduction starves the kiln of air' })).memory;
	await run('brain.recall', { query: 'reduction firing', session: 'link-1' });
	const links = await sql(
		`SELECT relation, strength FROM brain_link
		 WHERE (source_id = $1 AND target_id = $2) OR (source_id = $2 AND target_id = $1)`,
		[a, b]
	);
	expect(links).toEqual([{ relation: 'co_activated', strength: 0.3 }]);
	await run('brain.recall', { query: 'reduction firing', session: 'link-2' });
	const again = await sql(
		`SELECT relation, strength FROM brain_link
		 WHERE (source_id = $1 AND target_id = $2) OR (source_id = $2 AND target_id = $1)`,
		[a, b]
	);
	expect(again.length).toBe(1);
	expect(again[0].strength).toBeCloseTo(0.4, 6);
	const supports = await sql(
		`SELECT count(*)::int AS n FROM brain_link WHERE relation = 'supports'`
	);
	expect(supports[0].n).toBe(0);
});

test('recall returns at most the rows asked for', async () => {
	for (let i = 0; i < 5; i++) await run('brain.capture', { text: `Test tile number ${i} glazed` });
	const r = await run('brain.recall', { query: 'test tile glazed', limit: 3 });
	expect(r.items.length).toBe(3);
});
