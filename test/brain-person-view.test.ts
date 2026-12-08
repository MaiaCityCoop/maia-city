// I-97: a person opening a memory in the Brain view is not a recall. Only an agent's brain.get
// reinforces and wakes; a person's read leaves the memory's dynamics as they were.
import { expect, test } from 'bun:test';
import { ada, useBrain } from './helpers/brain';

const { run, sql } = useBrain('person-view');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: null, session: null };

test("a person's brain.get changes nothing; an agent's reinforces", async () => {
	const c = await run('brain.capture', { text: 'Ash glaze runs on vertical walls' });
	await sql(`UPDATE brain_memory SET state = 'dormant', accessibility = 0.03 WHERE id = $1`, [
		c.memory
	]);
	const before = (await sql('SELECT * FROM brain_memory WHERE id = $1', [c.memory]))[0];
	const seen = await run('brain.get', { id: c.memory }, person);
	expect(seen.content).toBe('Ash glaze runs on vertical walls');
	expect(Array.isArray(seen.link_list)).toBe(true);
	const after = (await sql('SELECT * FROM brain_memory WHERE id = $1', [c.memory]))[0];
	expect(after).toEqual(before);
	await run('brain.get', { id: c.memory });
	const recalled = (await sql('SELECT * FROM brain_memory WHERE id = $1', [c.memory]))[0];
	expect(recalled.state).toBe('active');
	expect(recalled.access_count).toBe(1);
});
