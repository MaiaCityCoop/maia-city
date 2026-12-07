// The admin dashboard and resource library: blobs and links read the same way.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { User } from '../api/identity';

let runOp: (name: string, input: unknown, user: User) => Promise<unknown>;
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
		filesDir: `/tmp/maia-library-${Date.now()}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
});
afterAll(() => stop());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (name: string, input: object = {}, user = admin) => runOp(name, input, user) as any;

test('library lists blobs and links alike, with what references them', async () => {
	const { id: intent } = await run('intent.create', { title: 'Library' });
	const { hash } = await run('blob.put', {
		base64: Buffer.from('# Notes\n\nHello').toString('base64'),
		contentType: 'text/markdown'
	});
	const file = await run('resource.add', {
		intent,
		kind: 'file',
		title: 'notes.md',
		blob_hash: hash
	});
	const link = await run('resource.add', {
		intent,
		kind: 'article',
		title: 'https://example.com/a',
		url: 'https://example.com/a'
	});
	await run('trace.append', {
		intent,
		kind: 'learned',
		title: 'Read the notes',
		resources: [{ kind: 'paper', title: 'Fix', url: 'https://example.com/fix' }]
	});

	const all = await run('resource.library');
	const kinds = all.map((r: { kind: string }) => r.kind);
	expect(kinds).toEqual(expect.arrayContaining(['file', 'article', 'paper']));
	const f = all.find((r: { id: string }) => r.id === file.id);
	expect([f.blob_type, f.blob_size, f.refs]).toEqual(['text/markdown', 14, 1]);
	expect((await run('resource.library', { kind: 'paper' })).length).toBe(1);

	const got = await run('resource.get', { id: link.id });
	expect(got.referenced_by.intents.map((i: { title: string }) => i.title)).toEqual(['Library']);
	const paper = (await run('resource.library', { kind: 'paper' }))[0];
	const fromTrace = await run('resource.get', { id: paper.id });
	expect(fromTrace.referenced_by.trace[0].title).toBe('Read the notes');
	expect(fromTrace.referenced_by.trace[0].intent).toMatch(/^I-\d+$/);

	await run('resource.update', { id: link.id, title: 'Example article' });
	expect((await run('resource.get', { id: link.id })).title).toBe('Example article');

	expect((await run('blob.text', { hash })).text).toBe('# Notes\n\nHello');

	const summary = await run('dashboard.summary');
	expect(summary.intents.idea).toBeGreaterThan(0);
	expect(summary.resources.file).toBe(1);
	expect(summary.blobs).toBe(1);
});

test('the library is for admins only', async () => {
	for (const op of ['dashboard.summary', 'resource.library'])
		await expect(run(op, {}, traveler)).rejects.toThrow('forbidden');
});
