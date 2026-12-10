// The gate library: versions by def_hash, activation that never loosens, retiring, reading.
import { expect, test } from 'bun:test';
import { activeGate, retiredGate } from './helpers/active-gate';
import { b64, gateDef } from './helpers/fixtures';
import { useLocal } from './helpers/local';

// A person: retiring gates and swapping their tests is a person's decision (I-53).
const { run, actors } = useLocal('gates');
const admin = actors.admin;
const src = (s: string) => ({ base64: b64(s) });
const MEASURED = 'measured';
/** The board-cost metric gate: v1, and any field changed by `extra`. */
const boardGate = (extra: Record<string, unknown> = {}) =>
	gateDef('gates/board-cost.ts', {
		title: 'Board stays light',
		runner: 'metric',
		rule: '<= 180000',
		tolerance: 0.05,
		strength: MEASURED,
		source: src('console.log(1)'),
		...extra
	});
/** The draft global test gate. */
const draftGlobal = () =>
	gateDef('gates/x.test.ts', { title: 'Draft global', scope: 'global', source: src('test') });

test('a gate is versioned by def_hash and changed by merged intents, never looser', async () => {
	const v1 = await run('gate.define', boardGate());
	expect(v1.def_hash).toMatch(/^[0-9a-f]{64}$/);
	expect((await run('gate.get', { id: v1.id })).state).toBe('draft');

	const v1def = boardGate();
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
	const again = await run('gate.define', boardGate({ id: v1.id, intent: i.id }));
	expect(again.def_hash).toBe(v1.def_hash);

	await expect(
		run('gate.define', { ...v1def, id: active.name, intent: i.id, rule: '<= 200000' })
	).rejects.toThrow('looser_rule');
	await expect(
		run('gate.define', { ...v1def, id: v1.id, intent: i.id, tolerance: 0.2 })
	).rejects.toThrow('looser_rule');
	const stricter = await activeGate(
		admin,
		boardGate({ id: v1.id, rule: '<= 170000', source: src('console.log(2)') })
	);
	const g = await run('gate.get', { id: v1.id });
	expect([g.rule, g.def_hash]).toEqual(['<= 170000', stricter.def_hash]);
	expect(g.defs).toHaveLength(2);

	await retiredGate(admin, v1.id);
	expect((await run('gate.get', { id: v1.id })).state).toBe('retired');
});

test('only active global gates reach an intent; one PR serves one intent', async () => {
	const a = await run('intent.create', { title: 'A' });
	const b = await run('intent.create', { title: 'B' });
	const draft = await run('gate.define', draftGlobal());
	expect(
		(await run('intent.get', { intent: a.id })).gates.map((g: { id: string }) => g.id)
	).not.toContain(draft.id);
	await activeGate(admin, { ...draftGlobal(), id: draft.id });
	expect(
		(await run('intent.get', { intent: a.id })).gates.map((g: { id: string }) => g.id)
	).toContain(draft.id);

	await run('intent.update', { intent: a.id, pr_number: 4242 });
	await expect(run('intent.update', { intent: b.id, pr_number: 4242 })).rejects.toThrow();
});
