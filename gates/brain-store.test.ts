// G (I-97) The brain's store: one shared memory for every agent. A capture is one object, a memory
// and its continuity note, that lands whole or not at all; either id reaches both; a correction
// replaces the pair and leaves one live version; a forget leaves no words reachable; every row
// keeps who wrote it. Spec brain-engine.md section 15, "Capture pairs, correction, forget".
import { expect, test } from 'bun:test';
import type { Memory, Note } from '../api/brain/types';
import { bob, useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('store');

test('empty words are refused', async () => {
	await expect(run('brain.capture', { text: '   ' })).rejects.toThrow();
});

test('a capture is a memory and its note, written by the agent and person who sent it', async () => {
	const c = await run('brain.capture', { text: 'The kiln fires at dawn', project: 'clay' });
	const [m]: Memory[] = await sql('SELECT * FROM brain_memory WHERE id = $1', [c.memory]);
	const [n]: Note[] = await sql('SELECT * FROM brain_note WHERE id = $1', [c.note]);
	expect(m.content).toBe('The kiln fires at dawn');
	expect(m.content_at_encoding).toBe(m.content);
	expect(n.memory_id).toBe(c.memory);
	expect(n.content).toBe('The kiln fires at dawn');
	expect([m.agent, m.person, n.agent, n.person]).toEqual([
		'Claude Code',
		'Ada',
		'Claude Code',
		'Ada'
	]);
	// Either id reaches the same object.
	expect((await run('brain.get', { id: c.note })).id).toBe(c.memory);
});

test('one shared brain: another agent reads it and sees who wrote it', async () => {
	const c = await run('brain.capture', { text: 'Glaze recipe uses ash from oak' });
	const got = await run('brain.get', { id: c.memory }, bob);
	expect(got.content).toBe('Glaze recipe uses ash from oak');
	expect(got.agent).toBe('Claude Code');
	const found = await run('brain.recall', { query: 'oak ash glaze' }, bob);
	expect(found.items.map((i: { id: string }) => i.id)).toContain(c.memory);
});

test('a failed write leaves nothing', async () => {
	const before = await sql('SELECT count(*)::int AS n FROM brain_memory');
	await sql(`CREATE FUNCTION brain_fail() RETURNS trigger LANGUAGE plpgsql AS
		$$ BEGIN RAISE EXCEPTION 'injected'; END $$`);
	await sql(`CREATE TRIGGER brain_fail BEFORE INSERT ON brain_note
		FOR EACH ROW EXECUTE FUNCTION brain_fail()`);
	try {
		await expect(run('brain.capture', { text: 'This never lands' })).rejects.toThrow();
	} finally {
		await sql('DROP TRIGGER brain_fail ON brain_note');
		await sql('DROP FUNCTION brain_fail()');
	}
	const after = await sql('SELECT count(*)::int AS n FROM brain_memory');
	expect(after[0].n).toBe(before[0].n);
});

test('correcting either id corrects both; two corrections leave one live version', async () => {
	const c = await run('brain.capture', { text: 'The studio opens at nine' });
	const one = await run('brain.correct', { id: c.note, text: 'The studio opens at ten' });
	const two = await run('brain.correct', { id: c.memory, text: 'The studio opens at eleven' });
	expect(two.memory).not.toBe(one.memory);
	// Every old id now names the current version.
	for (const id of [c.memory, c.note, one.memory, one.note])
		expect((await run('brain.get', { id })).content).toBe('The studio opens at eleven');
	const live = await sql(
		`SELECT count(*)::int AS n FROM brain_memory
		 WHERE state <> 'archived' AND content LIKE 'The studio opens%'`
	);
	expect(live[0].n).toBe(1);
	const liveNotes = await sql(
		`SELECT count(*)::int AS n FROM brain_note WHERE status = 'active' AND content LIKE 'The studio opens%'`
	);
	expect(liveNotes[0].n).toBe(1);
	// The words before the change are kept as a version, never rewritten.
	const versions = await sql('SELECT content FROM brain_version WHERE memory_id = $1', [
		two.memory
	]);
	expect(versions.map((v) => v.content)).toEqual(['The studio opens at ten']);
	const found = await run('brain.recall', { query: 'studio opens' });
	expect(found.items.map((i: { content: string }) => i.content)).toEqual([
		'The studio opens at eleven'
	]);
});

test('a version is written only when the words or the impact change', async () => {
	const c = await run('brain.capture', { text: 'Clay dries slower in winter' });
	await run('brain.recall', { query: 'clay dries winter' });
	await run('brain.get', { id: c.memory });
	await run('brain.maintain', {});
	const v = await sql('SELECT count(*)::int AS n FROM brain_version WHERE memory_id = $1', [
		c.memory
	]);
	expect(v[0].n).toBe(0);
});

test('forget leaves no words reachable; correct then forget leaves nothing', async () => {
	const c = await run('brain.capture', { text: 'The secret pigment is cobalt' });
	const fixed = await run('brain.correct', { id: c.memory, text: 'The secret pigment is iron' });
	await run('brain.forget', { id: c.note });
	for (const id of [c.memory, c.note, fixed.memory, fixed.note])
		await expect(run('brain.get', { id })).rejects.toThrow('not_found');
	const found = await run('brain.recall', { query: 'secret pigment cobalt iron' });
	expect(found.items).toEqual([]);
	// Nothing is hard-deleted: the rows stay, archived for good.
	const rows = await sql(`SELECT state, archive_reason FROM brain_memory WHERE id = ANY($1)`, [
		[c.memory, fixed.memory]
	]);
	expect(rows.every((r) => r.state === 'archived')).toBe(true);
	await expect(run('brain.correct', { id: fixed.memory, text: 'back' })).rejects.toThrow(
		'not_found'
	);
});

test('an unknown id forgets nothing', async () => {
	const before = await sql(`SELECT count(*)::int AS n FROM brain_memory WHERE state = 'archived'`);
	await expect(run('brain.forget', { id: crypto.randomUUID() })).rejects.toThrow('not_found');
	const after = await sql(`SELECT count(*)::int AS n FROM brain_memory WHERE state = 'archived'`);
	expect(after[0].n).toBe(before[0].n);
});
