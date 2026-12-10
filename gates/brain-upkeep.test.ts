// G (I-101) The brain keeps itself, and never more than asked. A scheduled job runs decay, linking
// and lessons when they are due (every 4 hours, deep once a day) and nothing when they are not.
// Linking needs two shared distinctive words and never touches archived memories or writes
// supports. A lesson is a faded agent memory's own agent-written impact, word for word, made once
// and reinforced once; forgetting its only teacher takes it too. The opt-in jobs exist switched
// off, with no budget, and only a person may switch them. Health checks only read.
// Spec brain-engine.md sections 7.2, 7.4 and 15, "Lessons" and "Encoding and links".
import { expect, test } from 'bun:test';
import type { Memory } from '../api/brain/types';
import { ada, days, useBrain } from '../test/helpers/brain';
import neon from '../neon';

const { run, sql } = useBrain('upkeep');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: null, session: null };
const row = async (id: string): Promise<Memory> =>
	(await sql('SELECT * FROM brain_memory WHERE id = $1', [id]))[0];
const cycles = async () => (await sql('SELECT count(*)::int AS n FROM brain_cycle'))[0].n as number;
const links = (a: string, b: string) =>
	sql(
		`SELECT relation, formed_by FROM brain_link
		 WHERE (source_id = $1 AND target_id = $2) OR (source_id = $2 AND target_id = $1)`,
		[a, b]
	);

/** A memory that has faded below the teaching line, a lived day or more ago. */
async function faded(text: string, impact = '', more = '') {
	const c = await run('brain.capture', { text, impact });
	const then = new Date(Date.now() - 4 * 86_400_000).toISOString();
	await sql(
		`UPDATE brain_memory SET created_at = $2, last_accessed = $2, accessibility = 0.1 ${more}
		 WHERE id = $1`,
		[c.memory, then]
	);
	for (const d of days(4))
		await sql('INSERT INTO brain_lived_day (day) VALUES ($1) ON CONFLICT DO NOTHING', [d]);
	return c.memory as string;
}

test("the brain actor's tick, every 4 hours, runs only what is due", async () => {
	// I-267: the upkeep is the brain actor's tick, kept by the engine's one schedule.
	const app = (await import('../api/index')).app;
	// I-308: each pass stands for a schedule minute later; the job's interval guard is cleared first.
	const pass = async () => {
		await sql('DELETE FROM job_slot');
		return app.request('/jobs/actors', { method: 'POST' });
	};
	await pass();
	await pass();
	const depths = async () =>
		(await sql('SELECT depth FROM brain_cycle ORDER BY at')).map((r) => r.depth);
	expect(await depths()).toEqual(['deep']);
	// A cycle asked again at once runs nothing; the next tick waits its 4 hours.
	expect((await run('brain.upkeep', {})).ran).toBeNull();
	await pass();
	expect(await cycles()).toBe(1);
	// Four hours on, a shallow cycle is due; the deep one is not.
	await sql(`UPDATE brain_cycle SET at = at - interval '5 hours'`);
	expect((await run('brain.upkeep', {})).ran).toBe('shallow');
	const { brainActor } = await import('../api/ops/brain-actor');
	expect(brainActor.tick).toEqual({ every_s: 4 * 3600 });
	const paths = Object.values(neon.triggers ?? {}).map((t) => t.functionPath);
	expect(paths).toContain('/jobs/actors');
	expect(paths).not.toContain('/jobs/brain-upkeep');
});

test('linking needs two shared distinctive words, skips archived ones and never writes supports', async () => {
	// Archived first, so nothing links to it at capture either (I-112 links at capture too).
	const gone = (await run('brain.capture', { text: 'Wipe dusty bisque before glaze dipping' }))
		.memory;
	await sql(`UPDATE brain_memory SET state = 'archived', archive_reason = 'decay' WHERE id = $1`, [
		gone
	]);
	const a = (await run('brain.capture', { text: 'Celadon glaze crawls over dusty bisque' })).memory;
	const b = (await run('brain.capture', { text: 'Dusty bisque makes any glaze crawl badly' }))
		.memory;
	const one = (await run('brain.capture', { text: 'Celadon greens come from iron' })).memory;
	// Upkeep links what capture did not: take the capture link away and run a cycle.
	await sql('DELETE FROM brain_link WHERE source_id IN ($1, $2) AND target_id IN ($1, $2)', [a, b]);
	await run('brain.upkeep', { depth: 'deep' });
	expect(await links(a, b)).toEqual([{ relation: 'co_activated', formed_by: 'consolidation' }]);
	expect(await links(a, one)).toEqual([]);
	expect(await links(a, gone)).toEqual([]);
	expect(await links(b, gone)).toEqual([]);
	const supports = await sql(
		`SELECT count(*)::int AS n FROM brain_link WHERE relation = 'supports'`
	);
	expect(supports[0].n).toBe(0);
});

test('a faded agent memory teaches its own impact, word for word, once', async () => {
	const m = await faded(
		'Fired the kiln too fast on Tuesday',
		'Ramp slowly through quartz inversion.'
	);
	await run('brain.upkeep', { depth: 'shallow' });
	const lessons = await sql(
		`SELECT l.* FROM brain_link k JOIN brain_memory l ON l.id = k.target_id
		 WHERE k.source_id = $1 AND k.relation = 'distilled_into'`,
		[m]
	);
	expect(lessons.length).toBe(1);
	const lesson = lessons[0] as Memory;
	expect(lesson.lesson).toBe(true);
	expect(lesson.content).toBe('Ramp slowly through quartz inversion.');
	expect(lesson.agent).toBe('Claude Code');
	// The same memory never teaches again: the lesson is not reinforced every cycle.
	await run('brain.upkeep', { depth: 'deep' });
	expect((await row(lesson.id)).strength).toBe(lesson.strength);
	// The memory itself keeps its words.
	expect((await row(m)).content).toBe('Fired the kiln too fast on Tuesday');
});

test('the same lesson is reinforced; different words stay separate', async () => {
	const before = (await sql(`SELECT count(*)::int AS n FROM brain_memory WHERE lesson`))[0].n;
	await faded('Glaze ran onto the shelf in May', 'Leave a dry foot on every pot');
	await faded('Another pot glued itself to the shelf', '  Leave a dry  foot on every pot. ');
	await faded('The shelf stuck again', 'Wax the foot of every pot');
	await run('brain.upkeep', { depth: 'shallow' });
	const made = await sql(
		`SELECT content, strength FROM brain_memory WHERE lesson ORDER BY created_at OFFSET $1`,
		[before]
	);
	expect(made.map((l) => l.content).sort()).toEqual([
		'Leave a dry foot on every pot',
		'Wax the foot of every pot'
	]);
	const dry = made.find((l) => l.content === 'Leave a dry foot on every pot');
	expect(dry.strength).toBeCloseTo(0.9, 6);
});

test('no lesson from a person, an empty or echoing impact, a standing or a fresh memory', async () => {
	const before = (await sql(`SELECT count(*)::int AS n FROM brain_memory WHERE lesson`))[0].n;
	await faded('Nothing was learned here at all');
	await faded('Repeat this sentence as the lesson', 'Repeat this sentence as the lesson');
	await faded('Standing rule kept', 'Standing rules never teach', ', standing = true');
	await faded('Sam wrote this one', 'People write their own lessons', ", impact_source = 'person'");
	const fresh = (
		await run('brain.capture', { text: 'Fresh and faint', impact: 'Too young to teach yet' })
	).memory;
	await sql('UPDATE brain_memory SET accessibility = 0.1 WHERE id = $1', [fresh]);
	await run('brain.upkeep', { depth: 'deep' });
	const after = (await sql(`SELECT count(*)::int AS n FROM brain_memory WHERE lesson`))[0].n;
	expect(after).toBe(before);
});

test('forgetting the only teacher takes the lesson; a lesson with two teachers stays', async () => {
	const solo = await faded('Cracked a platter by cooling fast', 'Cool platters with the door shut');
	const t1 = await faded('Lid warped in the first firing', 'Fire lids on their pots');
	const t2 = await faded('Second lid warped too', 'Fire lids on their pots');
	await run('brain.upkeep', { depth: 'shallow' });
	const lessonOf = async (id: string) =>
		(
			await sql(
				`SELECT target_id FROM brain_link WHERE source_id = $1 AND relation = 'distilled_into'`,
				[id]
			)
		)[0].target_id as string;
	const soloLesson = await lessonOf(solo);
	const shared = await lessonOf(t1);
	expect(await lessonOf(t2)).toBe(shared);
	await run('brain.forget', { id: solo });
	await run('brain.forget', { id: t1 });
	await expect(run('brain.get', { id: soloLesson })).rejects.toThrow('not_found');
	expect((await run('brain.get', { id: shared })).content).toBe('Fire lids on their pots');
});

// v2 (I-123): dreaming is always on and no longer a job; own_hour and days_work stay opt-in.
test('opt-in jobs start off with no budget, and only a person may switch them', async () => {
	const jobs = await run('brain.jobs', {});
	expect(jobs.map((j: { job: string }) => j.job).sort()).toEqual(['days_work', 'own_hour']);
	for (const j of jobs) expect(j).toMatchObject({ enabled: false, spend_limit_cents: 0 });
	await expect(
		run('brain.job_set', { job: 'own_hour', enabled: true, spend_limit_cents: 500 })
	).rejects.toThrow('person_only');
	await expect(
		run('brain.job_set', { job: 'own_hour', enabled: true, spend_limit_cents: 0 }, person)
	).rejects.toThrow('spend_limit');
	const r = await run('brain.upkeep', { depth: 'deep' });
	expect(r.jobs_ran).toEqual([]);
	expect((await run('brain.jobs', {})).every((j: { enabled: boolean }) => !j.enabled)).toBe(true);
});

test('health checks only read, and say when upkeep is overdue', async () => {
	await sql('DELETE FROM brain_lived_day');
	const tables = ['brain_memory', 'brain_link', 'brain_cycle', 'brain_lived_day', 'brain_job'];
	const snapshot = async () =>
		JSON.stringify(await Promise.all(tables.map((t) => sql(`SELECT * FROM ${t} ORDER BY 1`))));
	await sql(`UPDATE brain_cycle SET at = at - interval '9 hours'`);
	const before = await snapshot();
	const h = await run('brain.checks', {});
	expect(h.overdue).toBe(true);
	expect(h.jobs_on).toEqual([]);
	expect(typeof h.broken_pairs).toBe('number');
	expect(await snapshot()).toBe(before);
});
