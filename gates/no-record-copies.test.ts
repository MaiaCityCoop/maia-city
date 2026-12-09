// G (I-88, I-192) Records and our own repository are not artifacts. 2026-12-07: the library held
// a second row per referenced intent; 2026-12-09 (Samuel): "intents and PRs dont belong in our
// artifact store". A record (an intent, a gate) is named with an about link; our repository's
// PRs, commits, branches, paths and CI runs live on the intent and the verdicts. The I-192
// migration turns every old link to a record, or to a row that pointed at one, into an about
// link, removes record pointers and our own repository's rows with their links, and keeps every
// external link and file.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input?: object) => Promise<any>;
let stop = async () => {};
const person = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
const MIGRATION = '20261209170000_artifacts.sql';

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-norecordcopies-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, person);
});
afterAll(() => stop());

test('naming an intent is an about link on both sides, never an artifact', async () => {
	const a = await run('intent.create', { title: 'Refers' });
	const b = await run('intent.create', { title: 'Referred to' });
	await run('trace.append', { intent: a.id, kind: 'decided', title: 'Builds on B', about: [b.id] });
	expect((await run('intent.get', { intent: a.id })).artifacts).toEqual([]);
	const other = await run('intent.get', { intent: b.id });
	expect(other.referenced_by.map((r: { id: string }) => r.id)).toEqual([a.id]);
	expect(await run('artifact.library')).toEqual([]);
	await expect(
		run('artifact.add', { intent: a.id, kind: 'intent', title: 'B', target_id: b.id })
	).rejects.toThrow(/bad_input/);
});

test('the migration keeps every link to a record as about and drops what is not an artifact', async () => {
	const db = await PGlite.create({ extensions: { vector } });
	const dir = 'db/migrations/env';
	for (const f of readdirSync(dir)
		.filter((f) => f.endsWith('.sql') && f < MIGRATION)
		.sort())
		await db.exec(readFileSync(`${dir}/${f}`, 'utf8'));
	const id = () => crypto.randomUUID();
	const [a, b, t, copy, pr, ours, spec, file] = Array.from({ length: 8 }, id);
	await db.exec(`INSERT INTO intent (id, title) VALUES ('${a}', 'A'), ('${b}', 'B');
		INSERT INTO trace (id, kind, title, actor) VALUES ('${t}', 'note', 'cites', 'Ada');
		INSERT INTO blob (hash, size, content_type) VALUES ('${'f'.repeat(64)}', 2, 'text/plain');
		-- A copy made before I-88 refused them.
		ALTER TABLE resource DROP CONSTRAINT resource_no_record_copy;
		INSERT INTO resource (id, kind, title, target_id) VALUES ('${copy}', 'intent', 'B', '${b}');
		INSERT INTO resource (id, kind, title, locator) VALUES ('${pr}', 'pr', 'PR 7', '7');
		INSERT INTO resource (id, kind, title, url) VALUES
		  ('${ours}', 'doc', 'CI run', 'https://github.com/MaiaCityCoop/maia.city/actions/runs/1'),
		  ('${spec}', 'article', 'Spec', 'https://example.com/spec');
		INSERT INTO resource (id, kind, title, blob_hash) VALUES ('${file}', 'file', 'notes', '${'f'.repeat(64)}');
		INSERT INTO ref (from_id, rel, to_id) VALUES
		  ('${a}', 'resource', '${b}'), ('${t}', 'resource', '${copy}'), ('${a}', 'resource', '${pr}'),
		  ('${a}', 'resource', '${ours}'), ('${a}', 'resource', '${spec}'), ('${t}', 'resource', '${file}');`);
	await db.exec(readFileSync(`${dir}/${MIGRATION}`, 'utf8'));
	const rows = async (q: string) => (await db.query<Record<string, string>>(q)).rows;
	expect((await rows('SELECT id FROM artifact ORDER BY title')).map((r) => r.id)).toEqual([
		spec,
		file
	]);
	expect(await rows(`SELECT from_id, rel FROM ref WHERE to_id = '${b}' ORDER BY from_id`)).toEqual(
		[
			{ from_id: a, rel: 'about' },
			{ from_id: t, rel: 'about' }
		].sort((x, y) => x.from_id.localeCompare(y.from_id))
	);
	expect(
		(await rows(`SELECT to_id FROM ref WHERE rel = 'artifact' ORDER BY to_id`)).map((r) => r.to_id)
	).toEqual([spec, file].sort());
	expect(await rows(`SELECT 1 FROM ref WHERE rel = 'resource'`)).toEqual([]);
	await db.close();
});
