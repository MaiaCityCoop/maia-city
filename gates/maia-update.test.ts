// G-66 (I-176) avenMAIA edits intents as her person may. Before 2026-12-09 (I-47) she could run
// intent.update with only title and description, and only on an idea; the admin made her a subset
// of her account with full intent management ("avenMAIA shouldn't have some exception/position").
// Now intent.update is decided by authorize alone: any field, on an intent in any state, for an
// admin's avenMAIA; never for a traveler's, whose person may not update intents.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

/* eslint-disable @typescript-eslint/no-explicit-any */
let runOp: (name: string, input: unknown, user: any) => Promise<any>;
let stop = async () => {};
const admin = { id: 'u-upd', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
const her = (role: string) => ({
	...admin,
	role,
	liveRole: role,
	agent: true,
	client: 'avenMAIA',
	session: 's-upd'
});

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-update-${process.pid}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
});
afterAll(() => stop());

test('she may change any field of an intent past idea', async () => {
	const w = await runOp('intent.create', { title: 'Working one', state: 'working' }, admin);
	await runOp(
		'intent.update',
		{ intent: w.id, title: 'Renamed', goal: 'g', research: 'r', position: 3, branch: 'aven/x' },
		her('admin')
	);
	const got = await runOp('intent.get', { intent: w.id }, admin);
	expect([got.title, got.goal, got.research, got.branch, got.state]).toEqual([
		'Renamed',
		'g',
		'r',
		'aven/x',
		'working'
	]);
});

test('a traveler’s avenMAIA may not, because the traveler may not', async () => {
	const i = await runOp('intent.create', { title: 'Not theirs' }, admin);
	await expect(
		runOp('intent.update', { intent: i.id, title: 'x' }, her('traveler'))
	).rejects.toMatchObject({ code: 'forbidden' });
});

test('her role prompt names intent.update and no longer limits it to ideas', () => {
	const src = readFileSync(new URL('../api/ops/maia.ts', import.meta.url), 'utf8');
	expect(src).toMatch(/intent\.update/);
	expect(src).not.toMatch(/intent\.update with only intent, title and description/);
});
