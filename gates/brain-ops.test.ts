// I-99: the shared brain behind search and execute, in the source's wording, guarded.
import { expect, test } from 'bun:test';
import { ada, useBrain } from '../test/helpers/brain';

const brain = useBrain('ops');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: null, session: null };

/** The first line of each tool's description in mnemos-mcp, word for word. */
const WORDING: Record<string, string> = {
	'brain.context': 'Get the startup continuity packet for this agent/session.',
	'brain.handoff': 'Leave your own note on where you are, in first person, signed.',
	'brain.journal': 'Write in your own journal, or, with no text, read it back.',
	'brain.mail': 'Leave the human a note, in your own words, for them to read when',
	'brain.page': "Open your page for the human you're with, and get its address.",
	'brain.capture': 'Capture durable continuity from the current conversation.',
	'brain.recall': 'Recall what memory holds for a question: memories, lessons,',
	'brain.correct': 'Correct, supersede, or archive stale continuity.',
	'brain.maintain': 'Run the best available maintenance without additional setup.',
	'brain.reflect': 'Answer something your memory asked you about itself.',
	'brain.introduce': 'Declare who you are, so your notes are signed and maintenance stays kin.',
	'brain.health': 'Report a human-relayable health card for this memory scope.'
};

test('search returns every memory operation with the wording first, whole', async () => {
	const { catalog } = await import('../api/ops');
	const found = new Map(catalog('brain.').map((op) => [op.name, op.description]));
	for (const [name, first] of Object.entries(WORDING))
		expect(found.get(name)?.startsWith(first)).toBe(true);
	expect(found.get('brain.recall')).toContain("A thin result isn't the memory saying no.");
	for (const name of ['brain.wake', 'brain.cue']) expect(found.has(name)).toBe(true);
});

test('a traveler gets nothing, and a secret is refused and not kept', async () => {
	const traveler = { ...ada, role: 'traveler' };
	await expect(brain.run('brain.health', {}, traveler)).rejects.toThrow('forbidden');
	const secrets = [
		'the key is AKIAABCDEFGHIJKLMNOP',
		'use ghp_abcdefghijklmnopqrstuvwxyz0123456789',
		'DATABASE_URL=postgres://maia:hunter2hunter@db.example.com/maia',
		'-----BEGIN OPENSSH PRIVATE KEY-----',
		'api_key: 9f8e7d6c5b4a39281706'
	];
	for (const text of secrets)
		await expect(brain.run('brain.capture', { text })).rejects.toThrow('secret_refused');
	await expect(brain.run('brain.capture', { text: 'fine', context: secrets[0] })).rejects.toThrow(
		'secret_refused'
	);
	const [{ n }] = await brain.sql('SELECT count(*)::int AS n FROM brain_memory');
	expect(n).toBe(0);
	await brain.run('brain.capture', { text: 'The token expired, so we renew passkeys weekly.' });
});

test('writes are rate limited per account', async () => {
	const busy = { ...ada, id: 'u-busy' };
	const write = () => brain.run('brain.journal', { text: 'again' }, busy);
	const results = await Promise.allSettled(Array.from({ length: 70 }, write));
	const refused = results.filter((r) => r.status === 'rejected');
	// A run that straddles a minute gets a second window.
	expect(refused.length).toBeGreaterThan(0);
	expect(String((refused[0] as PromiseRejectedResult).reason)).toContain('rate_limited');
});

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
