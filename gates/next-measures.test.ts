// G (I-56) next measures the gates, then proposes. On a push to next the runner, once next serves
// the commit and passes its smoke check, measures every planned gate and reports it. All green:
// the intents the push carries move from merged to proposal, where a person signs the release
// (I-11). Until then they stay merged, marked as being checked on next (I-78); a failing gate holds
// them there. Only main moves a baseline.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { CiClaims } from '../api/ci';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input?: object) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
const person = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-next-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, person);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
});
afterAll(() => stop());

const push = (branch: 'main' | 'next', sha: string): CiClaims => ({
	sha,
	ref: `refs/heads/${branch}`,
	pr: null,
	event: 'push',
	branch,
	runId: `r-${branch}-${sha[0]}`
});

test('a report from next is judged, but only main moves the baseline', async () => {
	const g = await run('gate.define', {
		title: 'Fewer warnings',
		runner: 'metric',
		spec: { path: 'gates/warnings.ts' },
		rule: '<= 10',
		strength: 'measured',
		scope: 'global',
		source: { base64: Buffer.from('console.log(3)').toString('base64') }
	});
	await run('gate.activate', { id: g.id, def_hash: g.def_hash });
	const onNext = await ci(
		'gate.report',
		{ gate_id: g.id, def_hash: g.def_hash, value: 3 },
		push('next', 'a'.repeat(40))
	);
	expect([onNext.pass, onNext.tightened]).toEqual([true, false]);
	expect((await run('gate.get', { id: g.id })).baseline).toBeNull();
	const onMain = await ci(
		'gate.report',
		{ gate_id: g.id, def_hash: g.def_hash, value: 4 },
		push('main', 'b'.repeat(40))
	);
	expect(onMain.tightened).toBe(true);
});

test('state.propose moves tested intents on next to proposal; only next may propose', async () => {
	const i = await run('intent.create', { title: 'Tested on next', state: 'working' });
	await run('intent.update', { intent: i.id, pr_number: 777 });
	const merge = 'c'.repeat(40);
	await ci('state.merged', { pr: 777 }, push('main', merge));
	await ci('state.advance', { shas: [merge] }, push('next', 'd'.repeat(40)));
	const onNext = await run('intent.get', { intent: i.id });
	expect(onNext.state).toBe('merged');
	expect(
		(await run('intent.list')).find((x: { id: string }) => x.id === i.id).next_at
	).toBeTruthy();
	await expect(
		ci('state.propose', { shas: [merge] }, push('main', 'e'.repeat(40)))
	).rejects.toThrow();
	const r = await ci('state.propose', { shas: [merge] }, push('next', 'f'.repeat(40)));
	expect(r.moved).toEqual([(await run('intent.get', { intent: i.id })).name]);
	expect((await run('intent.get', { intent: i.id })).state).toBe('proposal');
});

test('the runner measures the gates on next and proposes only when all pass', () => {
	const src = readFileSync('scripts/gate-runner.ts', 'utf8');
	const next = src.slice(src.indexOf("if (pushed === 'next')"));
	const block = next.slice(0, next.indexOf('\n}\n'));
	expect(block).toMatch(/measureGates\(/);
	expect(block).toMatch(/\bpropose\(/);
	expect(block.indexOf('measureGates(')).toBeLessThan(block.search(/\bpropose\(/));
	expect(src).toMatch(/async function propose\([\s\S]{0,300}'state\.propose'/);
});
