// I-27: golden files. The API surface (every op's name, kind, capability and input schema, and every
// route) and the hash of every migration are frozen in the repository; the gates compare the
// code against them, so a change to either shows up in the PR's diff. After an intended change:
//   bun scripts/golden.ts --write
//
// I-65: one file per op, per route and per migration lock, and new migrations named by their UTC
// time, so two PRs that each add an op and a migration touch no file in common and merge cleanly.
//   test/golden/surface/ops/<op>.json         db/migrations/lock/<scope>/<migration>.blake3
//   test/golden/surface/routes/<route>.json   bun scripts/golden.ts --new <scope> <slug>
// I-173: and who holds which capability, group by group: test/golden/access/matrix.json.
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as z from 'zod';

export const SURFACE_DIR = 'test/golden/surface';
export const LOCK_DIR = 'db/migrations/lock';
export const MATRIX_FILE = 'test/golden/access/matrix.json';
/** The locks of the numbered migrations (0001..), frozen: no new entry is ever added here. */
export const LEGACY_LOCK = 'db/migrations/lock.json';
/** kept: G-40's first version imports this name; the same frozen file. */
export const LOCK_FILE = LEGACY_LOCK;
export const SCOPES = ['accounts', 'env'] as const;

type Op = { name: string; kind: string; capability: string; input: unknown };
export type Surface = { ops: Op[]; routes: string[] };

/** The API surface as plain JSON, ops and routes sorted. */
export async function surface(): Promise<Surface> {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-golden-${process.pid}`
	});
	try {
		const { ops } = await import('../api/ops');
		const app = (await import('../api/index')).default;
		return {
			ops: ops
				.map((o) => ({
					name: o.name,
					kind: o.kind,
					capability: o.capability,
					input: z.toJSONSchema(o.input, { io: 'input' })
				}))
				.sort((a, b) => a.name.localeCompare(b.name)),
			routes: [...new Set(app.routes.map((r) => `${r.method} ${r.path}`))].sort()
		};
	} finally {
		await local.stop();
	}
}

/** A route's file name: readable, and unique through a short hash of the exact route. */
export const routeFile = (route: string) =>
	`${route.replace(/[^A-Za-z0-9.-]+/g, '_').replace(/^_+|_+$/g, '')}-${bytesToHex(blake3(new TextEncoder().encode(route))).slice(0, 8)}.json`;

const json = (v: unknown) => `${JSON.stringify(v, null, '\t')}\n`;
const files = (dir: string) =>
	existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];

/** The surface as the golden files hold it. */
export function readSurface(root = '.'): Surface {
	const dir = join(root, SURFACE_DIR);
	const ops = files(join(dir, 'ops')).map(
		(f) => JSON.parse(readFileSync(join(dir, 'ops', f), 'utf8')) as Op
	);
	const routes = files(join(dir, 'routes')).map(
		(f) => JSON.parse(readFileSync(join(dir, 'routes', f), 'utf8')) as string
	);
	return { ops: ops.sort((a, b) => a.name.localeCompare(b.name)), routes: routes.sort() };
}

/** Writes one file per op and per route, and removes the files of ops and routes that are gone. */
export function writeSurface(s: Surface, root = '.') {
	const dir = join(root, SURFACE_DIR);
	const want = {
		ops: new Map(s.ops.map((o) => [`${o.name}.json`, o])),
		routes: new Map(s.routes.map((r) => [routeFile(r), r]))
	};
	for (const kind of ['ops', 'routes'] as const) {
		mkdirSync(join(dir, kind), { recursive: true });
		for (const f of files(join(dir, kind))) if (!want[kind].has(f)) rmSync(join(dir, kind, f));
		for (const [f, v] of want[kind]) writeFileSync(join(dir, kind, f), json(v));
	}
}

/** Every migration file and the BLAKE3 hash of its bytes. */
export function migrationHashes(root = '.') {
	const out: Record<string, string> = {};
	for (const scope of SCOPES)
		for (const f of readdirSync(join(root, 'db/migrations', scope))
			.filter((f) => f.endsWith('.sql'))
			.sort())
			out[`${scope}/${f}`] = bytesToHex(
				blake3(readFileSync(join(root, 'db/migrations', scope, f)))
			);
	return out;
}

/** The locked hash of every migration: the frozen legacy lock, then one file per new migration. */
export function readLocks(root = '.') {
	const legacy = join(root, LEGACY_LOCK);
	const out: Record<string, string> = existsSync(legacy)
		? (JSON.parse(readFileSync(legacy, 'utf8')) as Record<string, string>)
		: {};
	for (const scope of SCOPES) {
		const dir = join(root, LOCK_DIR, scope);
		if (!existsSync(dir)) continue;
		for (const f of readdirSync(dir).filter((f) => f.endsWith('.blake3')))
			out[`${scope}/${f.slice(0, -'.blake3'.length)}`] = readFileSync(join(dir, f), 'utf8').trim();
	}
	return out;
}

/** Locks every migration not locked yet. A lock is never rewritten: an edited migration fails. */
export function writeLocks(root = '.') {
	const locked = readLocks(root);
	for (const [f, h] of Object.entries(migrationHashes(root))) {
		if (locked[f]) continue;
		const [scope, name] = f.split('/');
		mkdirSync(join(root, LOCK_DIR, scope!), { recursive: true });
		writeFileSync(join(root, LOCK_DIR, scope!, `${name}.blake3`), `${h}\n`);
	}
}

/** Legacy migrations are numbered 0001.. without gaps; new ones carry their UTC time. */
const NAME = /^\w+\/(?:(\d{4})|(\d{14}))_[a-z0-9_]+\.sql$/;

/** What breaks the append-only rule: changed, missing or unlocked migrations, bad names, gaps. */
export function checkMigrations(root = '.'): string[] {
	const locks = readLocks(root);
	const now = migrationHashes(root);
	const problems: string[] = [];
	for (const [f, h] of Object.entries(locks))
		if (now[f] !== h) problems.push(`${f}: ${now[f] ? 'changed' : 'missing'}`);
	for (const f of Object.keys(now)) {
		if (!locks[f]) problems.push(`${f}: not locked`);
		if (!NAME.test(f)) problems.push(`${f}: name is neither 0001_x.sql nor <yyyymmddhhmmss>_x.sql`);
	}
	for (const scope of SCOPES) {
		const legacy = Object.keys(now)
			.map((f) => (f.startsWith(`${scope}/`) ? NAME.exec(f)?.[1] : undefined))
			.filter((n): n is string => !!n)
			.map(Number);
		if (legacy.some((n, i) => n !== i + 1)) problems.push(`${scope}: legacy numbering has a gap`);
	}
	return problems;
}

/** A new migration's file name: its UTC time to the second, then the slug. */
export function migrationName(slug: string, at = new Date()) {
	if (!/^[a-z0-9_]+$/.test(slug)) throw new Error('slug: lowercase letters, digits and _ only');
	return `${at.toISOString().replace(/\D/g, '').slice(0, 14)}_${slug}.sql`;
}

if (import.meta.main && process.argv[2] === '--new') {
	const [scope, slug] = process.argv.slice(3);
	if (!SCOPES.includes(scope as (typeof SCOPES)[number]) || !slug)
		throw new Error('usage: bun scripts/golden.ts --new <accounts|env> <slug>');
	const path = join('db/migrations', scope!, migrationName(slug));
	writeFileSync(path, `-- ${slug}\n`);
	console.log(`created ${path}; run bun run golden once it is written`);
}

if (import.meta.main && process.argv.includes('--write')) {
	writeSurface(await surface());
	writeLocks();
	const { matrix } = await import('../api/access');
	mkdirSync('test/golden/access', { recursive: true });
	writeFileSync(MATRIX_FILE, json(matrix()));
	console.log(`wrote ${SURFACE_DIR}, ${LOCK_DIR} and ${MATRIX_FILE}`);
}
