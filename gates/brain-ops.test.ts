// I-99: the brain behind search and execute, in the source's wording, guarded.
import { expect, test } from 'bun:test';
import { ada, useBrain } from '../test/helpers/brain';

const brain = useBrain('ops');

test('worded, admin only, no secrets, rate limited', async () => {
	const { catalog } = await import('../api/ops');
	const found = new Map(catalog('brain.').map((o) => [o.name, o.description]));
	const names = 'context handoff journal mail page capture recall correct maintain reflect';
	for (const n of `${names} introduce health wake cue`.split(' '))
		expect(found.has(`brain.${n}`)).toBe(true);
	expect(found.get('brain.recall')).toStartWith('Recall what memory holds for a question');
	expect(found.get('brain.recall')).toContain("A thin result isn't the memory saying no.");
	const traveler = { ...ada, role: 'traveler' };
	await expect(brain.run('brain.health', {}, traveler)).rejects.toThrow('forbidden');
	const text = `the key is AKIA${'ABCDEFGHIJKLMNOP'}`; // made up, built so no key sits in the file
	await expect(brain.run('brain.capture', { text })).rejects.toThrow('secret_refused');
	const [{ n }] = await brain.sql('SELECT count(*)::int AS n FROM brain_memory');
	expect(n).toBe(0);
	const write = () => brain.run('brain.journal', { text: 'again' });
	const all = await Promise.allSettled(Array.from({ length: 130 }, write));
	expect(all.filter((r) => r.status === 'rejected').length).toBeGreaterThan(0);
	await expect(write()).rejects.toThrow('rate_limited');
});
