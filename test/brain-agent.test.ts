// I-99: what the brain ops do beyond the gate: signatures, wake, cue and reflect.
import { expect, test } from 'bun:test';
import { ada, useBrain } from './helpers/brain';

const brain = useBrain('agent');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: null, session: null };

test('the journal reads back, and a signature follows its session', async () => {
	await brain.run('brain.journal', { text: 'a quiet day', signed_as: 'claude-test-1' });
	const read = await brain.run('brain.journal', {});
	expect(read.entries[0]).toMatchObject({ text: 'a quiet day', model: 'claude-test-1' });
	await brain.run('brain.introduce', { agent_model: 'claude-test-2' });
	expect((await brain.run('brain.health')).you.model).toBe('claude-test-2');
});

test('wake returns structured items, own handoff first, replies once', async () => {
	const project = 'maia.city';
	await brain.run('brain.handoff', { project, text: 'mine', session: 's-1' });
	await brain.run('brain.handoff', { project, text: 'theirs', session: 's-2' });
	await brain.run('brain.capture', { text: 'agent rule', standing: true, impact: 'check twice' });
	await brain.run('brain.capture', { text: 'person rule', standing: true }, person);
	await brain.run('brain.mail', { text: 'Please keep it short.' }, person);
	const wake = await brain.run('brain.wake', { session: 's-1', project });
	expect(wake.handoff.text).toBe('mine');
	expect(wake.handoffs.map((h: { text: string }) => h.text)).toEqual(['theirs']);
	// Only a person signs: an agent's standing rule carries no signature.
	const signed = Object.fromEntries(
		wake.standing.map((s: { text: string; signed_by: string | null }) => [s.text, s.signed_by])
	);
	expect(signed).toEqual({ 'agent rule': null, 'person rule': 'Sam' });
	expect(wake.changing[0].text).toBe('check twice');
	expect(wake.replies.map((r: { text: string }) => r.text)).toEqual(['Please keep it short.']);
	await brain.run('brain.shown', { ids: [wake.replies[0].id] });
	expect((await brain.run('brain.wake', { session: 's-1', project })).replies).toEqual([]);
});

test('cue needs two shared words and reinforces nothing', async () => {
	const project = 'maia.city';
	await brain.run('brain.capture', {
		text: 'Deploys to staging happen through the release train.',
		impact: 'Never deploy staging by hand.',
		project
	});
	const cue = (prompt: string) => brain.run('brain.cue', { session: 's-3', project, prompt });
	const { items } = await cue('how do we deploy staging before the release train leaves');
	expect(items[0]).toMatchObject({
		kind: 'memory',
		text: 'Deploys to staging happen through the release train.',
		signed_by: null
	});
	expect((await cue('tell me about the weather and the staging')).items).toEqual([]);
	const [{ n }] = await brain.sql(
		"SELECT count(*)::int AS n FROM brain_reinforcement WHERE session = 's-3'"
	);
	expect(n).toBe(0);
});

test('reflect writes what a memory means, in the given words', async () => {
	const { memory } = await brain.run('brain.capture', { text: 'The judge runs on live.' });
	await brain.run('brain.reflect', {
		target_id: memory,
		text: 'Ship before measuring.',
		verdict: 'answer'
	});
	expect((await brain.run('brain.get', { id: memory })).impact).toBe('Ship before measuring.');
	await brain.run('brain.reflect', { target_id: memory, text: 'gone', verdict: 'no_longer_true' });
	const [row] = await brain.sql('SELECT state FROM brain_memory WHERE id = $1', [memory]);
	expect(row.state).toBe('archived');
});
