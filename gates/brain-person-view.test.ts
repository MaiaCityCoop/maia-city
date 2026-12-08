// G (I-108) Looking at a memory does not change it. A person opening a memory in the Brain view
// (brain.get from a browser session) leaves its strength, stability, reach, recall count, state and
// the brain's lived days as they were, and so do brain.summary and brain.list. Only an agent's
// brain.get is a recall: it reinforces once per session and wakes a dormant memory (Brain 1).
import { expect, test } from 'bun:test';
import type { Memory } from '../api/brain/types';
import { ada, useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('person-view');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: undefined };

type Dynamics = Pick<
	Memory,
	'strength' | 'stability' | 'accessibility' | 'access_count' | 'state' | 'last_accessed'
>;

const snapshot = async (id: string) => {
	const [m]: Dynamics[] = await sql(
		`SELECT strength, stability, accessibility, access_count, state, last_accessed
		 FROM brain_memory WHERE id = $1`,
		[id]
	);
	const [d] = await sql('SELECT count(*)::int AS n FROM brain_lived_day');
	const [r] = await sql('SELECT count(*)::int AS n FROM brain_reinforcement WHERE memory_id = $1', [
		id
	]);
	return { ...m, lived_days: d.n, reinforcements: r.n };
};

test('a person opening a memory, or the lists around it, changes nothing', async () => {
	const { memory } = await run('brain.capture', { text: 'The view only looks' });
	await sql(`UPDATE brain_memory SET state = 'dormant', accessibility = 0.05 WHERE id = $1`, [
		memory
	]);
	await sql('DELETE FROM brain_lived_day');
	const before = await snapshot(memory);
	const seen = await run('brain.get', { id: memory }, person);
	expect(seen.content).toBe('The view only looks');
	await run('brain.summary', {}, person);
	await run('brain.list', { kind: 'memories' }, person);
	expect(await snapshot(memory)).toEqual(before);
});

test("an agent's brain.get is still a recall: it reinforces and wakes", async () => {
	const { memory } = await run('brain.capture', { text: 'An agent remembers' });
	await sql(`UPDATE brain_memory SET state = 'dormant' WHERE id = $1`, [memory]);
	await run('brain.get', { id: memory });
	const after = await snapshot(memory);
	expect([after.access_count, after.state, after.reinforcements]).toEqual([1, 'active', 1]);
	expect(after.lived_days).toBeGreaterThan(0);
});
