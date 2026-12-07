// G (I-88) Records are not copied into resources. 2026-12-07: the resource library held a second
// row per referenced intent ('I-1 One judge on live', preview just 'Intent I-1'). Now a
// reference to an intent or a gate points at the record's own UUID: no resource row is made,
// the referencing side lists it, the referenced side lists who references it, the library lists
// the record as itself, existing copies are folded back by a migration without losing a link,
// and the database refuses a new copy.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input?: object) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let stop = async () => {};
const person = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-norecordcopies-${process.pid}`
	});
	stop = local.stop;
	sql = (q, p = []) => local.adapters.db.query(q, p);
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, person);
});
afterAll(() => stop());

const resources = async () => (await sql('SELECT count(*)::int AS n FROM resource'))[0].n as number;

test('referencing an intent makes no resource row; both sides show the reference', async () => {
	const a = await run('intent.create', { title: 'Refers' });
	const b = await run('intent.create', { title: 'Referred to' });
	const before = await resources();
	await run('resource.add', { intent: a.id, kind: 'intent', title: 'B', target_id: b.id });
	await run('trace.append', {
		intent: a.id,
		kind: 'decided',
		title: 'Builds on B',
		resources: [{ kind: 'intent', title: 'B', target_id: b.id }]
	});
	expect(await resources()).toBe(before);
	const got = await run('intent.get', { intent: a.id });
	expect(got.resources.map((r: { id: string; kind: string }) => [r.id, r.kind])).toEqual([
		[b.id, 'intent']
	]);
	expect(got.trace[0].resources.map((r: { id: string }) => r.id)).toEqual([b.id]);
	const other = await run('intent.get', { intent: b.id });
	expect(other.referenced_by.map((r: { id: string }) => r.id)).toEqual([a.id]);
});

test('the library lists a referenced record as itself, counted like the dashboard', async () => {
	const a = await run('intent.create', { title: 'Cites' });
	const b = await run('intent.create', { title: 'Cited' });
	await run('resource.add', { intent: a.id, kind: 'intent', title: 'B', target_id: b.id });
	const lib = (await run('resource.library')) as { id: string; target_name: string | null }[];
	const row = lib.find((r) => r.id === b.id)!;
	expect(row.target_name).toBe((await run('intent.get', { intent: b.id })).name);
	expect(lib.filter((r) => r.id === b.id)).toHaveLength(1);
});

test('the database refuses a copy of a record', async () => {
	const b = await run('intent.create', { title: 'Not to be copied' });
	await expect(
		sql(`INSERT INTO resource (id, kind, title, target_id) VALUES ($1, 'intent', 'copy', $2)`, [
			crypto.randomUUID(),
			b.id
		])
	).rejects.toThrow();
	await expect(
		run('resource.add', { kind: 'intent', title: 'loose', url: 'https://example.com' })
	).rejects.toThrow(/bad_input/);
});

test('the migration moves every link from a copy to the record, then drops the copy', async () => {
	const a = await run('intent.create', { title: 'Had a copy' });
	const b = await run('intent.create', { title: 'Was copied' });
	const t = await run('trace.append', { intent: a.id, kind: 'note', title: 'cited the copy' });
	const copy = crypto.randomUUID();
	await sql('ALTER TABLE resource DROP CONSTRAINT resource_no_record_copy');
	await sql(`INSERT INTO resource (id, kind, title, target_id) VALUES ($1, 'intent', 'B', $2)`, [
		copy,
		b.id
	]);
	await sql(
		`INSERT INTO ref (from_id, rel, to_id) VALUES ($1, 'resource', $3), ($2, 'resource', $3)`,
		[a.id, t.id, copy]
	);
	const file = readdirSync('db/migrations/env').find((f) => f.endsWith('_no_record_copies.sql'))!;
	for (const stmt of readFileSync(`db/migrations/env/${file}`, 'utf8')
		.replace(/--.*$/gm, '')
		.split(';')
		.map((x) => x.trim())
		.filter(Boolean))
		await sql(stmt);
	expect((await sql('SELECT 1 FROM resource WHERE id = $1', [copy])).length).toBe(0);
	const links = await sql(
		`SELECT from_id FROM ref WHERE to_id = $1 AND rel = 'resource' ORDER BY from_id`,
		[b.id]
	);
	expect(links.map((l) => l.from_id).sort()).toEqual([a.id, t.id].sort());
	expect((await sql('SELECT 1 FROM ref WHERE to_id = $1', [copy])).length).toBe(0);
});
