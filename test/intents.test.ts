// Intents and the universal entities they reference, through the ops registry.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { User } from '../api/identity';

let runOp: (name: string, input: unknown, user: User) => Promise<unknown>;
let blobHash: (bytes: Uint8Array) => string;
let stop = async () => {};
const admin: User = { id: 'u-admin', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
const traveler: User = {
	id: 'u-trav',
	name: 'Tom',
	role: 'traveler',
	liveRole: 'traveler',
	agent: false
};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-intents-${Date.now()}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
	({ blobHash } = await import('../api/ops/intents'));
});
afterAll(() => stop());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (name: string, input: object = {}, user = admin) => runOp(name, input, user) as any;

test('BLAKE3 matches the official test vector', () => {
	expect(blobHash(new Uint8Array())).toBe(
		'af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262'
	);
});

test('an intent gathers todos, resources, trace and gates; moves are traced', async () => {
	const { id } = await run('intent.create', {
		title: 'Intent schema',
		description: 'One SSOT for every intent.',
		goal: '## Goal\nShip it.\n\n## First principles\nOne table, no copies.',
		research: 'Long notes.'
	});
	const { name } = await run('intent.get', { intent: id });
	expect(name).toMatch(/^I-\d+$/);

	await run('todo.add', { intent: name, title: 'Write the migration' });
	await run('resource.add', {
		intent: id,
		kind: 'article',
		title: 'Redesigning source control',
		url: 'https://www.anthropic.com/research/redesigning-source-control'
	});
	const { hash } = await run('blob.put', {
		base64: Buffer.from('research dump').toString('base64'),
		contentType: 'text/markdown'
	});
	expect(
		(await run('blob.put', { base64: Buffer.from('research dump').toString('base64') })).hash
	).toBe(hash);
	await run('resource.add', { intent: id, kind: 'file', title: 'dump.md', blob_hash: hash });
	await run('trace.append', {
		intent: id,
		kind: 'decided',
		title: 'Gates stand alone',
		description: 'Many intents share them',
		summary: 'Tried owning gates per intent first; most rules are global.',
		resources: [
			{ kind: 'article', title: 'Notes', url: 'https://example.com/notes' },
			{ kind: 'commit', title: 'Add ref table', locator: '2b13989' },
			{ kind: 'path', title: 'Migration', locator: 'db/migrations/env/0002_intents.sql' }
		]
	});
	const gate = await run('gate.define', {
		title: 'Migrations apply on PGlite',
		runner: 'test',
		strength: 'tested',
		spec: { path: 'gates/migrations.test.ts' },
		rule: '== 1',
		source: { base64: Buffer.from('test').toString('base64') }
	});
	const guide = await run('gate.define', {
		title: 'Every query and mutation is an op',
		runner: 'review',
		strength: 'guideline',
		scope: 'global',
		spec: { path: 'gates/ops.md' },
		rule: '== 1',
		source: { base64: Buffer.from('Every query is an op').toString('base64') }
	});
	await run('gate.activate', { id: guide.id, def_hash: guide.def_hash });
	await run('intent.require', { intent: id, gate: gate.id });
	await run('intent.move', { intent: id, state: 'defined', why: 'Gates written' });

	const full = await run('intent.get', { intent: name });
	expect(full.state).toBe('defined');
	expect(full.todos.map((t: { title: string }) => t.title)).toEqual(['Write the migration']);
	expect(full.resources).toHaveLength(2);
	expect(full.resources[1].blob_size).toBe(13);
	expect(full.trace.map((t: { kind: string }) => t.kind)).toEqual(['state', 'decided']);
	expect(full.trace[0].title).toBe('idea -> defined');
	expect(full.trace[0].description).toBe('Gates written');
	expect(full.trace[1].summary).toContain('most rules are global');
	expect(full.trace[1].resources.map((r: { kind: string }) => r.kind)).toEqual([
		'article',
		'commit',
		'path'
	]);
	expect(full.trace[1].resources[1].locator).toBe('2b13989');
	expect(
		full.gates.map((g: { title: string; required: boolean }) => [g.title, g.required])
	).toEqual(
		expect.arrayContaining([
			['Migrations apply on PGlite', true],
			['Every query and mutation is an op', false]
		])
	);

	const listed = await run('intent.list');
	expect(listed.find((i: { id: string }) => i.id === id).gates).toBe(1);
	const { url } = await run('blob.url', { hash });
	expect(url).toContain('blobs');
});

test('resources need exactly one target; travelers have no access', async () => {
	const { id } = await run('intent.create', { title: 'Guarded' });
	await expect(
		run('resource.add', {
			intent: id,
			kind: 'doc',
			title: 'Two targets',
			url: 'https://example.com',
			target_id: id
		})
	).rejects.toThrow(/exactly one/);
	await expect(run('intent.get', { intent: id }, traveler)).rejects.toThrow('forbidden');
	await expect(run('intent.list', {}, traveler)).rejects.toThrow('forbidden');
	await expect(
		run('trace.append', { intent: id, kind: 'note', title: 'x' }, traveler)
	).rejects.toThrow('forbidden');
	await expect(run('trace.append', { intent: id, kind: 'state', title: 'x' })).rejects.toThrow(
		/bad_input/
	);
});
