// I-41: an admin can remove someone from Members (here: the stray avenMAIA entry). Elsewhere it
// drops the entry in that environment; on live (the account system) it deletes the account,
// whose role, sessions and passkeys cascade. Never yourself; a person's click, not an agent's.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { Adapters } from '../api/adapters';
import type { User } from '../api/identity';

let stop = async () => {};
let adapters: Adapters;
let runOp: (name: string, input: unknown, user: User) => Promise<unknown>;

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-members-${process.pid}`
	});
	stop = local.stop;
	adapters = local.adapters;
	({ runOp } = await import('../api/ops'));
	await adapters.db.query(
		`INSERT INTO member (user_id, name, live_role) VALUES ('me', 'Samuel', 'admin'), ('av-1', 'avenMAIA', 'traveler')
		 ON CONFLICT (user_id) DO NOTHING`
	);
});
afterAll(() => stop());

const admin: User = { id: 'me', name: 'Samuel', role: 'admin', liveRole: 'admin', agent: false };
const names = async () =>
	((await runOp('members.list', {}, admin)) as { members: { name: string }[] }).members.map(
		(m) => m.name
	);
const code = (p: Promise<unknown>) =>
	p.then(
		() => 'ok',
		(e: { code?: string }) => e.code
	);

test('removing the avenMAIA entry takes it off Members', async () => {
	expect(await names()).toContain('avenMAIA');
	expect(await runOp('members.remove', { id: 'av-1' }, admin)).toEqual({
		ok: true,
		account: false
	});
	expect(await names()).not.toContain('avenMAIA');
});

test('not yourself, not someone unknown, not as a traveler', async () => {
	expect(await code(runOp('members.remove', { id: 'me' }, admin))).toBe('cannot_remove_self');
	expect(await code(runOp('members.remove', { id: 'nobody' }, admin))).toBe('not_found');
	expect(
		await code(runOp('members.remove', { id: 'me' }, { ...admin, id: 't', role: 'traveler' }))
	).toBe('forbidden');
	expect(await names()).toContain('Samuel');
});

test('on the account system the account itself is deleted, and its role with it', async () => {
	const { accountsAdapter } = await import('../api/adapters/accounts');
	const db = adapters.db;
	await db.query('CREATE TABLE "user" (id text PRIMARY KEY, name text)');
	await db.query(
		'CREATE TABLE account_role (user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE, role text)'
	);
	await db.query(`INSERT INTO "user" VALUES ('av-2', 'avenMAIA'), ('keep', 'Other')`);
	await db.query(`INSERT INTO account_role VALUES ('av-2', 'traveler'), ('keep', 'traveler')`);
	expect(await accountsAdapter(db, false).remove('av-2')).toBe(false);
	expect(await accountsAdapter(db, true).remove('av-2')).toBe(true);
	expect(await db.query('SELECT id FROM "user" ORDER BY id')).toEqual([{ id: 'keep' }]);
	expect(await db.query('SELECT user_id FROM account_role')).toEqual([{ user_id: 'keep' }]);
	await db.query('DROP TABLE account_role, "user"');
});

test('the Members page removes with a confirmed button; agents cannot', async () => {
	const app = (await import('../api/index')).default;
	expect(app.routes.some((r) => r.method === 'DELETE' && r.path === '/api/members/:id')).toBe(true);
	const { catalog } = await import('../api/ops');
	expect(JSON.stringify(catalog())).not.toContain('members.remove');
	const page = readFileSync(new URL('../src/lib/Members.svelte', import.meta.url), 'utf8');
	expect(page).toMatch(/confirm\(/);
	expect(page).toMatch(/method: 'DELETE'/);
});
