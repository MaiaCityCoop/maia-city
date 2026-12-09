// I-185 (rule 50 of I-175): every op is run by a test. These are the ops no test called before:
// each is run on a fresh local environment and its answer checked, so a change that breaks one fails
// here instead of on live.
import { expect, test } from 'bun:test';
import { DESTINATIONS, TYPES } from '../src/lib/content';
import { ada, useBrain } from './helpers/brain';

const { run } = useBrain('op-coverage');

test('app.boot says who you are and opens the board, its gates and its claims live', async () => {
	const boot = await run('app.boot');
	expect(boot.me).toMatchObject({ id: ada.id, name: ada.name, role: 'admin' });
	expect(Object.keys(boot.live).sort()).toEqual([
		'intent.live',
		'intent.live_claims',
		'intent.live_gates',
		'intent.live_prs'
	]);
	const traveler = { ...ada, id: 'u-trav', role: 'traveler', liveRole: 'traveler', agent: false };
	expect((await run('app.boot', {}, traveler)).live).toEqual({});
});

test('intent.live_gates and intent.live_claims hand out a live handle like the board', async () => {
	const board = await run('intent.live');
	for (const op of ['intent.live_gates', 'intent.live_claims']) {
		const handle = await run(op);
		expect(Object.keys(handle).sort()).toEqual(Object.keys(board).sort());
	}
});

test('intent.heartbeat keeps a claim and intent.release frees it, only with the current token', async () => {
	const { id } = await run('intent.create', { title: 'Held by a heartbeat', state: 'defined' });
	const { claim } = await run('intent.claim', { intent: id });
	const beat = await run('intent.heartbeat', { intent: id, token: claim.token, lease_s: 900 });
	expect(beat.token).toBe(claim.token);
	expect(new Date(beat.expires_at).getTime()).toBeGreaterThan(new Date(claim.expires_at).getTime());
	await expect(run('intent.heartbeat', { intent: id, token: claim.token + 1 })).rejects.toThrow(
		'not_holder'
	);
	await run('intent.release', { intent: id, token: claim.token, why: 'done here' });
	await expect(run('intent.heartbeat', { intent: id, token: claim.token })).rejects.toThrow(
		'not_holder'
	);
	const { trace } = await run('intent.get', { intent: id });
	expect(trace.map((t: { title: string }) => t.title)).toContain('Released by Claude Code');
});

test('artifact.list finds an artifact by its words; ref.add links two entities', async () => {
	const { id: intent } = await run('intent.create', { title: 'Artifacts' });
	const word = `needle-${crypto.randomUUID().slice(0, 8)}`;
	const r = await run('artifact.add', {
		intent,
		kind: 'article',
		title: `About ${word}`,
		url: 'https://example.com/needle'
	});
	const found = await run('artifact.list', { q: word });
	expect(found.map((x: { id: string }) => x.id)).toEqual([r.id]);
	expect((await run('artifact.list', {})).length).toBeGreaterThanOrEqual(1);

	const { id: other } = await run('intent.create', { title: 'Linked from a trace record' });
	const { id: record } = await run('trace.append', { intent, kind: 'note', title: 'Points on' });
	const linked = await run('ref.add', { from: record, rel: 'about', to: other });
	expect(linked.id).toBe(other);
	const { trace } = await run('intent.get', { intent: other });
	expect(trace.map((t: { id: string }) => t.id)).toContain(record);
});

test('brain.page links the Brain view; brain.context wakes a session and finds memories', async () => {
	expect((await run('brain.page')).url).toMatch(/\/brain$/);
	const c = await run('brain.capture', {
		text: 'Kiln vents open before the glaze firing',
		project: 'x'
	});
	const wake = await run('brain.context', { project: 'x' });
	expect(wake.matches).toBeUndefined();
	const asked = await run('brain.context', {
		query: 'kiln glaze firing',
		project: 'x',
		max_results: 3
	});
	expect(asked.matches.map((m: { id: string }) => m.id)).toContain(c.memory);
});

test('stories.destinations and its content alias list every type and destination', async () => {
	for (const op of ['stories.destinations', 'content.destinations'])
		expect(await run(op)).toEqual({ types: TYPES, destinations: DESTINATIONS });
});

test('a story is updated, its post edited back to draft and dropped, under both names', async () => {
	for (const ns of ['stories', 'content'] as const) {
		const name = (op: string) => `${ns}.${op}`;
		const { id: story } = await run(name('create_story'), { title: 'Day 2', body: 'Before' });
		const update = ns === 'stories' ? 'stories.update_story' : 'content.update_story';
		await run(update, { story, body: 'After' });
		expect((await run(name('story'), { story })).body).toBe('After');
		await expect(run(update, { story: crypto.randomUUID(), title: 'Nobody' })).rejects.toThrow(
			'not_found'
		);

		const { id: post } = await run(name('draft'), {
			story,
			platform: 'x',
			type: 'text',
			content: { text: 'We began.' }
		});
		await run(name('submit'), { post });
		await run('stories.edit', { post, content: { text: 'We began again.' } });
		const edited = (await run(name('story'), { story })).posts.find(
			(p: { id: string }) => p.id === post
		);
		expect(edited).toMatchObject({ state: 'draft', content: { text: 'We began again.' } });
		await run('stories.drop', { post });
		const dropped = (await run(name('story'), { story })).posts.find(
			(p: { id: string }) => p.id === post
		);
		expect(dropped?.state ?? 'dropped').toBe('dropped');
	}
});

test('storage.test_upload keeps a file and links it for a minute', async () => {
	const base64 = Buffer.from('hello storage').toString('base64');
	const r = await run('storage.test_upload', { name: 'hello world.txt', base64 });
	expect(r.bytes).toBe(13);
	expect(r.key).toMatch(/^tests\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]+-hello world\.txt$/);
	expect(typeof r.url).toBe('string');
});
