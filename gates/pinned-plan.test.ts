// G (I-76) A merge during a gate run no longer fails it with 'not measured'. 2026-12-07 #176, #185
// and #187 went red only because intents merged between the plan job and the report job: the
// judge recomputed the plan at report time and demanded gates nobody had measured. Now the judge
// pins the plan it hands out to the run: every later call of that run (gate.plan again, reuse,
// finish) is held to exactly that plan. Leaving out a planned gate still fails and a new run plans
// the new gates. I-298: on a PR the gate activated meanwhile is not 'not reported' but still
// counts: the check is red, names it as not measured here, and the run goes again (main keeps
// measuring it on its next run).
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';
import { activeGate } from '../test/helpers/active-gate';
import type { User } from '../api/identity';

let run: (name: string, input?: object) => Promise<any>;
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
const admin: User = { id: 'u-pin', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
const summaries: string[] = [];

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-pinned-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, admin);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
	const { setForge } = await import('../api/forge');
	setForge({
		check: async (c) => void summaries.push(c.summary),
		pulls: async () => ({})
	});
});
afterAll(() => stop());

const pr = (runId: string, n = 41): CiClaims => ({
	sha: runId.padEnd(40, '0').replace(/[^0-9a-f]/g, 'a'),
	ref: `refs/pull/${n}/merge`,
	pr: n,
	event: 'pull_request',
	runId
});

async function gate(title: string) {
	const g = await activeGate(admin, {
		title,
		runner: 'test',
		spec: { path: `gates/${title}.test.ts` },
		rule: '== 1',
		strength: 'tested',
		scope: 'global',
		source: { base64: Buffer.from(`// ${title}`).toString('base64') }
	});
	return g as { id: string; def_hash: string };
}
type Planned = { gate_id: string; def_hash: string; name: string };
const plan = async (c: CiClaims) => (await ci('gate.plan', {}, c)).gates as Planned[];
const report = (c: CiClaims, gates: Planned[]) =>
	Promise.all(
		gates.map((g) =>
			ci('gate.report', { sandboxed: true, gate_id: g.gate_id, def_hash: g.def_hash, value: 1 }, c)
		)
	);
const finish = (c: CiClaims) => ci('gate.finish', { head_sha: 'f'.repeat(40) }, c);

test('a gate activated mid-run is not reported missing; the PR check names it and is red', async () => {
	const a = await gate('pin-alpha');
	const r1 = pr('a1');
	const planned = await plan(r1);
	expect(planned.map((g) => g.gate_id)).toContain(a.id);
	// Another PR merges meanwhile and its gate goes active.
	const b = await gate('pin-beta');
	// The report job asks again: the same plan, pinned to the run.
	const again = await plan(r1);
	expect(again.map((g) => g.gate_id)).toEqual(planned.map((g) => g.gate_id));
	expect((await ci('gate.reuse', {}, r1)).missing).not.toContain('pin-beta');
	await report(r1, planned);
	const f = await finish(r1);
	expect([f.conclusion, f.missing]).toEqual(['failure', []]);
	const name = (await run('gate.get', { id: b.id })).name;
	expect(summaries.at(-1)).toContain(name);
	expect(summaries.at(-1)).toMatch(/not measured here/i);
});

test('a run that leaves out a gate of its own plan still fails', async () => {
	const r2 = pr('b2');
	const planned = await plan(r2);
	await report(r2, planned.slice(1));
	const f = await finish(r2);
	expect(f.conclusion).toBe('failure');
	expect(f.missing).toEqual([planned[0].name]);
});

test('a new run plans the gates active now', async () => {
	const c = await gate('pin-gamma');
	expect((await plan(pr('c3'))).map((g) => g.gate_id)).toContain(c.id);
});
