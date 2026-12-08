// G (I-97) The brain forgets on the lived clock. Time passes only on days some agent did something;
// an absence costs nothing. Decay: accessibility * exp(-0.01 * e^(-3*stability) * linkFactor *
// lived hours); below 0.05 a memory goes dormant, below 0.01 it is archived. The last 72 lived
// hours hold a 0.4 floor, a standing memory never fades, and maintenance never writes words.
// Spec brain-engine.md sections 4.1, 4.2 and 15, "Decay and time".
import { expect, test } from 'bun:test';
import { decayStep, livedHours } from '../api/brain/laws';
import { days, useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('decay');
const at = (s: string) => new Date(`${s}Z`);

test('only lived days count; an absence costs nothing', () => {
	const lived = new Set(['2026-01-01', '2026-01-02']);
	// A month away from 2 Jan noon to 1 Feb noon: only the rest of 2 Jan was lived.
	expect(livedHours(at('2026-01-02T12:00:00'), at('2026-02-01T12:00:00'), lived)).toBe(12);
	// Fully lived days count in full.
	expect(livedHours(at('2026-01-01T00:00:00'), at('2026-01-03T00:00:00'), lived)).toBe(48);
	// Nothing lived, nothing passes; time never runs backwards.
	expect(livedHours(at('2026-03-01T00:00:00'), at('2026-04-01T00:00:00'), lived)).toBe(0);
	expect(livedHours(at('2026-01-02T00:00:00'), at('2026-01-01T00:00:00'), lived)).toBe(0);
});

test('the decay law', () => {
	const m = {
		accessibility: 0.5,
		strength: 0.5,
		stability: 0.1,
		state: 'active',
		domain: 'topical'
	};
	const out = decayStep(m, { ageH: 100, windowH: 100, links: 0 });
	expect(out.accessibility).toBeCloseTo(0.5 * Math.exp(-0.01 * Math.exp(-0.3) * 100), 3);
	expect(out.strength).toBeCloseTo(0.5 * Math.exp(-0.1 * 0.01 * Math.exp(-0.3) * 100), 3);
	// Links slow it; they count in both directions.
	const linked = decayStep(m, { ageH: 100, windowH: 100, links: 2 });
	expect(linked.accessibility).toBeGreaterThan(out.accessibility);
	// Only the window since the last cycle decays, so cycles never compound.
	const short = decayStep(m, { ageH: 1000, windowH: 10, links: 0 });
	expect(short.accessibility).toBeCloseTo(0.5 * Math.exp(-0.01 * Math.exp(-0.3) * 10), 3);
	// The last 72 lived hours hold a floor of 0.4.
	expect(
		decayStep({ ...m, accessibility: 0.3 }, { ageH: 10, windowH: 10, links: 0 })
	).toMatchObject({ accessibility: 0.4 });
	// Thresholds: dormant below 0.05, archived below 0.01.
	expect(decayStep({ ...m, accessibility: 0.049 }, { ageH: 500, windowH: 0, links: 0 }).state).toBe(
		'dormant'
	);
	expect(decayStep({ ...m, accessibility: 0.009 }, { ageH: 500, windowH: 0, links: 0 }).state).toBe(
		'archived'
	);
	// A foundational memory keeps half its reach.
	const f = decayStep(
		{ ...m, domain: 'foundational', accessibility: 0.2 },
		{ ageH: 500, windowH: 500, links: 0 }
	);
	expect(f.accessibility).toBe(0.5);
	// Stability grows with lived time for well-linked memories, not per cycle.
	const idle = decayStep(m, { ageH: 500, windowH: 0, links: 5 });
	expect(idle.stability).toBe(0.1);
	const day = decayStep(m, { ageH: 500, windowH: 24, links: 5 });
	expect(day.stability).toBeGreaterThan(0.1);
});

/** One memory set back in time, with every day since lived or not. */
async function aged(text: string, back: number, lived: boolean, more = '') {
	const c = await run('brain.capture', { text });
	const then = new Date(Date.now() - back * 86_400_000).toISOString();
	await sql(
		`UPDATE brain_memory SET created_at = $2, last_accessed = $2, stability = 0.1,
		 accessibility = 0.5 ${more} WHERE id = $1`,
		[c.memory, then]
	);
	if (lived)
		for (const d of days(back))
			await sql('INSERT INTO brain_lived_day (day) VALUES ($1) ON CONFLICT DO NOTHING', [d]);
	return c.memory as string;
}

const row = async (id: string) => (await sql('SELECT * FROM brain_memory WHERE id = $1', [id]))[0];

test('a lived month fades a memory to the archive; standing ones stay', async () => {
	await sql('DELETE FROM brain_cycle');
	const plain = await aged('Wedging removes air pockets', 40, true);
	const standing = await aged('Always ask before firing', 40, true, ', standing = true');
	const before = await row(standing);
	await run('brain.maintain', {});
	const p = await row(plain);
	expect(p.state).toBe('archived');
	expect(p.archive_reason).toBe('decay');
	expect(p.content).toBe('Wedging removes air pockets');
	const s = await row(standing);
	expect(s.state).toBe('active');
	expect(s.accessibility).toBe(before.accessibility);
});

test('decay reaches dormant memories and carries them to the archive', async () => {
	await sql('DELETE FROM brain_cycle');
	const d = await aged('Trimming at leather hard', 30, true, `, state = 'dormant'`);
	await sql('UPDATE brain_memory SET accessibility = 0.04 WHERE id = $1', [d]);
	await run('brain.maintain', {});
	expect((await row(d)).state).toBe('archived');
});

test('maintenance writes no words, makes no memories, and moves no beliefs', async () => {
	await sql('DELETE FROM brain_cycle');
	const id = await aged('Bisque before glaze', 5, true);
	await run('brain.capture', { text: 'Cones measure heat work', impact: 'I check cones now' });
	const b = await run('brain.believe', {
		content: 'Slow cooling prevents cracks',
		verdict: 'hold'
	});
	const words = async () =>
		sql(`SELECT id, content, impact FROM brain_memory ORDER BY id`).then((r) => JSON.stringify(r));
	const notes = async () =>
		sql(`SELECT id, content FROM brain_note ORDER BY id`).then((r) => JSON.stringify(r));
	const [w, n] = [await words(), await notes()];
	await run('brain.maintain', {});
	await run('brain.maintain', {});
	expect(await words()).toBe(w);
	expect(await notes()).toBe(n);
	const [belief] = await sql('SELECT confidence FROM brain_belief WHERE id = $1', [b.belief]);
	expect(Number(belief.confidence)).toBe(0.4);
	expect((await row(id)).state).toBe('active');
});

test('maintenance does not count as a lived day', async () => {
	await sql('DELETE FROM brain_lived_day');
	await run('brain.maintain', {});
	expect((await sql('SELECT count(*)::int AS n FROM brain_lived_day'))[0].n).toBe(0);
	await run('brain.recall', { query: 'anything at all' });
	expect((await sql('SELECT count(*)::int AS n FROM brain_lived_day'))[0].n).toBe(1);
});
