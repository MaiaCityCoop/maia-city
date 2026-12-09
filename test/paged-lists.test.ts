// I-198: every list op pages. A page holds at most limit rows; asking again from the cursor gives the
// next rows, none skipped or repeated; a page shorter than limit is the last; a limit above the
// op's ceiling is refused; and no collection op in the golden surface is left without a limit.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { User } from '../api/identity';
import { resolve } from 'node:path';

let runOp: (name: string, input: unknown, user: User) => Promise<unknown>;
let stop = async () => {};
const admin: User = { id: 'u-pager', name: 'Pia', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-paged-${process.pid}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
});
afterAll(() => stop());

type Row = { id: string; name: string };
const run = (name: string, input: object = {}) => runOp(name, input, admin) as Promise<Row[]>;

test('intent.list pages: limit rows at a time, from the cursor, the last page short', async () => {
	for (let n = 1; n <= 5; n++) await runOp('intent.create', { title: `Paged ${n}` }, admin);
	const everything = await run('intent.list', { limit: 500 });
	expect(everything.length).toBeGreaterThanOrEqual(5);

	const first = await run('intent.list', { limit: 2 });
	const second = await run('intent.list', { limit: 2, cursor: '2' });
	expect(first.length).toBe(2);
	expect(second.length).toBe(2);
	expect(first.map((r) => r.id)).toEqual(everything.slice(0, 2).map((r) => r.id));
	expect(second.map((r) => r.id)).toEqual(everything.slice(2, 4).map((r) => r.id));

	// Paging to the end gives every row exactly once, and the last page is short.
	const seen: string[] = [];
	for (let offset = 0; ; offset += 2) {
		const page = await run('intent.list', { limit: 2, cursor: String(offset) });
		seen.push(...page.map((r) => r.id));
		if (page.length < 2) break;
	}
	expect(seen).toEqual(everything.map((r) => r.id));
	expect(new Set(seen).size).toBe(seen.length);
});

test('a limit above the ceiling, or a cursor that is not an offset, is refused', async () => {
	await expect(run('intent.list', { limit: 501 })).rejects.toThrow();
	await expect(run('gate.list', { cursor: 'next' })).rejects.toThrow();
	await expect(run('resource.list', { limit: 0 })).rejects.toThrow();
});

test('maia.history pages from the newest message back, each page shown oldest first', async () => {
	const { getAdapters } = await import('../api/adapters');
	for (let n = 1; n <= 5; n++)
		await getAdapters().db.query(
			`INSERT INTO maia_message (id, user_id, role, content, steps) VALUES ($1, $2, 'user', $3, '[]')`,
			[crypto.randomUUID(), admin.id, `message ${n}`]
		);
	const history = (input: object) =>
		runOp('maia.history', input, admin) as Promise<{ messages: { content: string }[] }>;
	const newest = await history({ limit: 2 });
	expect(newest.messages.map((m) => m.content)).toEqual(['message 4', 'message 5']);
	const before = await history({ limit: 2, cursor: '2' });
	expect(before.messages.map((m) => m.content)).toEqual(['message 2', 'message 3']);
});

test('the golden surface has no collection op without a limit (G-230 reads 0)', () => {
	const r = Bun.spawnSync(['bun', 'gates/arch/unpaged-lists.ts'], {
		cwd: resolve(import.meta.dir, '..')
	});
	expect(r.stderr.toString()).toBe('');
	expect(Number(r.stdout.toString().trim())).toBe(0);
});
