// I-65: no file that every change rewrites. Two branches that each add an op and a migration
// merge into each other without a conflict: the golden surface is one file per op and per
// route, each migration has its own lock file, and new migrations are named by their UTC time
// instead of the next free number (two PRs took 0014 on 2026-12-07).
import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
	checkMigrations,
	migrationName,
	readSurface,
	surface,
	writeLocks,
	writeSurface,
	type Surface
} from '../scripts/golden';

const git = (dir: string, ...args: string[]) => {
	const p = Bun.spawnSync(['git', ...args], {
		cwd: dir,
		env: {
			PATH: process.env.PATH ?? '',
			HOME: dir,
			GIT_AUTHOR_NAME: 't',
			GIT_AUTHOR_EMAIL: 't@t',
			GIT_COMMITTER_NAME: 't',
			GIT_COMMITTER_EMAIL: 't@t'
		}
	});
	return { ok: p.exitCode === 0, out: `${p.stdout}${p.stderr}` };
};

const op = (name: string) => ({
	name,
	kind: 'query',
	role: 'admin',
	mcp: true,
	input: { type: 'object' }
});
const base: Surface = { ops: [op('intent.get'), op('intent.list')], routes: ['GET /health'] };

/** One branch's change: an op, a route and a migration, written as the tools write them. */
function change(dir: string, branch: string, s: Surface, slug: string, at: Date) {
	git(dir, 'checkout', '-q', '-b', branch, 'main');
	writeSurface(s, dir);
	writeFileSync(join(dir, 'db/migrations/env', migrationName(slug, at)), `-- ${slug}\n`);
	writeLocks(dir);
	git(dir, 'add', '-A');
	git(dir, 'commit', '-qm', branch);
}

test('two branches that each add an op and a migration merge without a conflict', () => {
	const dir = mkdtempSync(join(tmpdir(), 'maia-shared-'));
	git(dir, 'init', '-q', '-b', 'main');
	for (const scope of ['accounts', 'env'])
		mkdirSync(join(dir, 'db/migrations', scope), { recursive: true });
	writeFileSync(join(dir, 'db/migrations/env/0001_init.sql'), '-- init\n');
	writeSurface(base, dir);
	writeLocks(dir);
	git(dir, 'add', '-A');
	git(dir, 'commit', '-qm', 'base');

	const a = { ops: [...base.ops, op('alpha.run')], routes: [...base.routes, 'GET /alpha'] };
	const b = { ops: [...base.ops, op('beta.run')], routes: [...base.routes, 'POST /beta'] };
	change(dir, 'a', a, 'alpha', new Date('2026-12-08T10:00:00Z'));
	change(dir, 'b', b, 'beta', new Date('2026-12-08T10:00:01Z'));

	git(dir, 'checkout', '-q', 'main');
	expect(git(dir, 'merge', '-q', '--no-edit', 'a').ok).toBe(true);
	const second = git(dir, 'merge', '-q', '--no-edit', 'b');
	expect(second.out).not.toContain('CONFLICT');
	expect(second.ok).toBe(true);

	expect(readSurface(dir).ops.map((o) => o.name)).toEqual([
		'alpha.run',
		'beta.run',
		'intent.get',
		'intent.list'
	]);
	expect(readSurface(dir).routes).toEqual(['GET /alpha', 'GET /health', 'POST /beta']);
	expect(checkMigrations(dir)).toEqual([]);
});

test('an op that is gone leaves no golden file; an edited migration is caught', () => {
	const dir = mkdtempSync(join(tmpdir(), 'maia-shared-'));
	for (const scope of ['accounts', 'env'])
		mkdirSync(join(dir, 'db/migrations', scope), { recursive: true });
	writeFileSync(join(dir, 'db/migrations/env/0001_init.sql'), '-- init\n');
	writeSurface(base, dir);
	writeLocks(dir);
	writeSurface({ ...base, ops: [op('intent.get')] }, dir);
	expect(readSurface(dir).ops.map((o) => o.name)).toEqual(['intent.get']);

	writeFileSync(join(dir, 'db/migrations/env/0001_init.sql'), '-- init, edited\n');
	writeLocks(dir);
	expect(checkMigrations(dir)).toEqual(['env/0001_init.sql: changed']);
	writeFileSync(join(dir, 'db/migrations/env/0003_skip.sql'), '-- gap\n');
	writeLocks(dir);
	expect(checkMigrations(dir)).toContain('env: legacy numbering has a gap');
	expect(migrationName('add_x', new Date('2026-12-08T09:08:07Z'))).toBe('20261208090807_add_x.sql');
});

test('the repository has no file every change rewrites', async () => {
	expect(existsSync('test/golden/surface.json')).toBe(false);
	// The numbered migrations' lock is frozen; new migrations lock themselves, one file each.
	const legacy = JSON.parse(readFileSync('db/migrations/lock.json', 'utf8')) as Record<
		string,
		string
	>;
	expect(Object.keys(legacy).every((f) => /^\w+\/\d{4}_/.test(f))).toBe(true);
	expect(readFileSync('package.json', 'utf8')).not.toContain('lock.json');
	expect(checkMigrations()).toEqual([]);
	expect(await surface()).toEqual(readSurface());
}, 30_000);
