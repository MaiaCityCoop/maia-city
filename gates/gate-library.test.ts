// G-8 (I-17) The gate library for the viewer: every gate with its latest verdict and usage.
// v2 (I-73): fixture gates become active through a merged intent (test/helpers/active-gate.ts).
import { expect, test } from 'bun:test';
import { activeGate } from '../test/helpers/active-gate';
import { b64, claims, gateDef } from '../test/helpers/fixtures';
import { actors, useLocal } from '../test/helpers/local';

const { admin, traveler } = actors;
const { run, ci } = useLocal('gate-lib');

const define = (title: string, scope: string) =>
	activeGate(
		admin,
		gateDef(`gates/${title}.test.ts`, { title, scope, source: { base64: b64(title) } })
	);

test('gate.library lists every gate, global first, with its latest verdict and usage', async () => {
	const g = await define('global-one', 'global');
	const r = await define('referenced-one', 'referenced');
	const intent = await run('intent.create', { title: 'Uses it' });
	await run('intent.require', { intent: intent.id, gate: r.id });
	const sha = 'c'.repeat(40);
	await ci(
		'gate.report',
		{ gate_id: g.id, def_hash: g.def_hash, value: 1 },
		claims.main(sha, { runId: '1' })
	);

	const lib = await run('gate.library');
	expect(lib[0]).toMatchObject({
		name: expect.stringMatching(/^G-\d+$/),
		scope: 'global',
		state: 'active'
	});
	const gl = lib.find((x: { id: string }) => x.id === g.id);
	expect(gl.latest).toMatchObject({ pass: true, value: 1, commit_sha: sha });
	const rl = lib.find((x: { id: string }) => x.id === r.id);
	// Required by 'Uses it' and by the intent that proposed it.
	expect([rl.latest, rl.required_by]).toEqual([null, 2]);
	for (const k of ['title', 'runner', 'rule', 'strength', 'baseline', 'def_hash'])
		expect(gl).toHaveProperty(k);
});

test('only admins read the library', async () => {
	await expect(run('gate.library', {}, traveler)).rejects.toThrow('forbidden');
});
