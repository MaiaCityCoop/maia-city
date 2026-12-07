// The gate library: versions by def_hash, activation that never loosens, retiring, reading.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { User } from '../api/identity';
import { activeGate, retiredGate } from './helpers/active-gate';

let runOp: (name: string, input: unknown, user: User) => Promise<unknown>;
let stop = async () => {};
// A person: retiring gates and swapping their tests is a person's decision (I-53).
const admin: User = { id: 'u-admin', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gates-${Date.now()}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
});
afterAll(() => stop());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (name: string, input: object = {}, user = admin) => runOp(name, input, user) as any;
const src = (s: string) => ({ base64: Buffer.from(s).toString('base64') });

test('a gate is versioned by def_hash and changed by merged intents, never looser', async () => {
	const v1 = await run('gate.define', {
		title: 'Board stays light',
		runner: 'metric',
		spec: { path: 'gates/board-cost.ts' },
		rule: '<= 180000',
		tolerance: 0.05,
		strength: 'measured',
		source: src('console.log(1)')
	});
	expect(v1.def_hash).toMatch(/^[0-9a-f]{64}$/);
	expect((await run('gate.get', { id: v1.id })).state).toBe('draft');

	const v1def = {
		title: 'Board stays light',
		runner: 'metric',
		spec: { path: 'gates/board-cost.ts' },
		rule: '<= 180000',
		tolerance: 0.05,
		strength: 'measured',
		source: src('console.log(1)')
	};
	expect((await activeGate(admin, { ...v1def, id: v1.id })).def_hash).toBe(v1.def_hash);
	const active = await run('gate.get', { id: v1.id });
	expect([active.state, active.def_hash, active.rule]).toEqual([
		'active',
		v1.def_hash,
		'<= 180000'
	]);
	expect(active.name).toMatch(/^G-\d+$/);

	// The same definition again is the same version.
	const i = await run('intent.create', { title: 'Changes the board gate' });
	const again = await run('gate.define', {
		id: v1.id,
		intent: i.id,
		title: 'Board stays light',
		runner: 'metric',
		spec: { path: 'gates/board-cost.ts' },
		rule: '<= 180000',
		tolerance: 0.05,
		strength: 'measured',
		source: src('console.log(1)')
	});
	expect(again.def_hash).toBe(v1.def_hash);

	await expect(
		run('gate.define', { ...v1def, id: active.name, intent: i.id, rule: '<= 200000' })
	).rejects.toThrow('looser_rule');
	await expect(
		run('gate.define', { ...v1def, id: v1.id, intent: i.id, tolerance: 0.2 })
	).rejects.toThrow('looser_rule');
	const stricter = await activeGate(admin, {
		id: v1.id,
		title: 'Board stays light',
		runner: 'metric',
		spec: { path: 'gates/board-cost.ts' },
		rule: '<= 170000',
		tolerance: 0.05,
		strength: 'measured',
		source: src('console.log(2)')
	});
	const g = await run('gate.get', { id: v1.id });
	expect([g.rule, g.def_hash]).toEqual(['<= 170000', stricter.def_hash]);
	expect(g.defs).toHaveLength(2);

	await retiredGate(admin, v1.id);
	expect((await run('gate.get', { id: v1.id })).state).toBe('retired');
});

test('only active global gates reach an intent; one PR serves one intent', async () => {
	const a = await run('intent.create', { title: 'A' });
	const b = await run('intent.create', { title: 'B' });
	const draft = await run('gate.define', {
		title: 'Draft global',
		runner: 'test',
		spec: { path: 'gates/x.test.ts' },
		rule: '== 1',
		strength: 'tested',
		scope: 'global',
		source: src('test')
	});
	expect(
		(await run('intent.get', { intent: a.id })).gates.map((g: { id: string }) => g.id)
	).not.toContain(draft.id);
	await activeGate(admin, {
		id: draft.id,
		title: 'Draft global',
		runner: 'test',
		spec: { path: 'gates/x.test.ts' },
		rule: '== 1',
		strength: 'tested',
		scope: 'global',
		source: src('test')
	});
	expect(
		(await run('intent.get', { intent: a.id })).gates.map((g: { id: string }) => g.id)
	).toContain(draft.id);

	await run('intent.update', { intent: a.id, pr_number: 4242 });
	await expect(run('intent.update', { intent: b.id, pr_number: 4242 })).rejects.toThrow();
});
