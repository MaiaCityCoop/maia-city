// G (I-53) A new test for an existing gate needs a person. Agents act as admin, so an agent could
// swap the source of an active gate for one that always passes. The first version of a gate stays
// agent-writable; activating another source or spec for a gate that was ever active, and retiring
// a gate, need a person (a browser session, not an agent token). The gate viewer offers it.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let runOp: (name: string, input: unknown, user: any) => Promise<any>;
let stop = async () => {};
const agent = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
const person = { ...agent, agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-approval-${process.pid}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
});
afterAll(() => stop());

const b64 = (s: string) => Buffer.from(s).toString('base64');
const def = (id: string | undefined, src: string, more: Record<string, unknown> = {}) => ({
	...(id ? { id } : {}),
	title: 'Holds',
	runner: 'test',
	spec: { path: 'gates/holds.test.ts' },
	rule: '== 1',
	strength: 'tested',
	source: { base64: b64(src) },
	...more
});
const refused = (p: Promise<unknown>) =>
	p.then(
		() => null,
		(e: Error) => e.message
	);

test('an agent may define and activate the first version of a gate', async () => {
	const g = await runOp('gate.define', def(undefined, 'first v1'), agent);
	await runOp('gate.activate', { id: g.id, def_hash: g.def_hash }, agent);
	expect((await runOp('gate.get', { id: g.id }, agent)).state).toBe('active');
});

test('a new source or spec for an active gate needs a person', async () => {
	const g = await runOp('gate.define', def(undefined, 'swap v1'), agent);
	await runOp('gate.activate', { id: g.id, def_hash: g.def_hash }, agent);
	const swapped = await runOp('gate.define', def(g.id, 'always passes'), agent);
	expect(
		await refused(runOp('gate.activate', { id: g.id, def_hash: swapped.def_hash }, agent))
	).toContain('needs_person');
	const filtered = await runOp(
		'gate.define',
		def(g.id, 'swap v1', { spec: { path: 'gates/holds.test.ts', name: 'x' } }),
		agent
	);
	expect(
		await refused(runOp('gate.activate', { id: g.id, def_hash: filtered.def_hash }, agent))
	).toContain('needs_person');
	await runOp('gate.activate', { id: g.id, def_hash: swapped.def_hash }, person);
	expect((await runOp('gate.get', { id: g.id }, agent)).def_hash).toBe(swapped.def_hash);
});

test('a retired gate keeps the rule: a new source to revive it needs a person', async () => {
	const g = await runOp('gate.define', def(undefined, 'revive v1'), agent);
	await runOp('gate.activate', { id: g.id, def_hash: g.def_hash }, agent);
	await runOp('gate.retire', { id: g.id }, person);
	const v2 = await runOp('gate.define', def(g.id, 'revive v2'), agent);
	expect(
		await refused(runOp('gate.activate', { id: g.id, def_hash: v2.def_hash }, agent))
	).toContain('needs_person');
});

test('an agent may still tighten the rule of the same source', async () => {
	const g = await runOp(
		'gate.define',
		def(undefined, 'same', { runner: 'metric', rule: '<= 10' }),
		agent
	);
	await runOp('gate.activate', { id: g.id, def_hash: g.def_hash }, agent);
	const tighter = await runOp(
		'gate.define',
		def(g.id, 'same', { runner: 'metric', rule: '<= 5' }),
		agent
	);
	await runOp('gate.activate', { id: g.id, def_hash: tighter.def_hash }, agent);
	expect((await runOp('gate.get', { id: g.id }, agent)).rule).toBe('<= 5');
});

test('retiring a gate needs a person', async () => {
	const g = await runOp('gate.define', def(undefined, 'r'), agent);
	await runOp('gate.activate', { id: g.id, def_hash: g.def_hash }, agent);
	expect(await refused(runOp('gate.retire', { id: g.id }, agent))).toContain('needs_person');
	await runOp('gate.retire', { id: g.id }, person);
	expect((await runOp('gate.get', { id: g.id }, agent)).state).toBe('retired');
});

test('the gate viewer lets a person approve a waiting version', () => {
	const view = readFileSync('src/lib/GateView.svelte', 'utf8');
	expect(view).toMatch(/op[^(]*\(\s*'gate\.activate'/);
});
