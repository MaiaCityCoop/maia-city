// G (I-53) The judge's own check blocks merges. The required check used to be the job name
// 'gates / gates' from the PR's own gates.yml, which the PR can rewrite. Now the runner ends with
// gate.finish and the judge posts the check 'maia judge' itself, through the GitHub App, on the
// PR's head commit: success only when every planned gate was reported for this run and passed.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { CiClaims } from '../api/ci';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input?: object) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
type Check = { sha: string; name: string; conclusion: string; summary: string };
const posted: Check[] = [];
const person = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-judgecheck-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, person);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
	const { setForge } = await import('../api/forge');
	setForge({ check: async (c: Check) => void posted.push(c) });
});
afterAll(() => stop());

const pr = (n: number, sha: string): CiClaims => ({
	sha,
	ref: `refs/pull/${n}/merge`,
	pr: n,
	event: 'pull_request',
	runId: `r${n}`
});
const head = (c: string) => c.repeat(40);

/** A global gate, first versions only. */
async function gate(title: string) {
	const g = await run('gate.define', {
		title,
		runner: 'test',
		spec: { path: `gates/${title}.test.ts` },
		rule: '== 1',
		strength: 'tested',
		scope: 'global',
		source: { base64: Buffer.from(`// ${title}`).toString('base64') }
	});
	await run('gate.activate', { id: g.id, def_hash: g.def_hash });
	return g as { id: string; def_hash: string };
}
const report = (claims: CiClaims, g: { id: string; def_hash: string }, value: number) =>
	ci('gate.report', { gate_id: g.id, def_hash: g.def_hash, value }, claims);

test('every planned gate reported and passing: the judge posts success on the head commit', async () => {
	const a = await gate('alpha');
	const b = await gate('beta');
	const claims = pr(7, 'a'.repeat(40));
	await report(claims, a, 1);
	await report(claims, b, 1);
	const r = await ci('gate.finish', { head_sha: head('b') }, claims);
	expect(r.conclusion).toBe('success');
	const c = posted.at(-1)!;
	expect([c.sha, c.name, c.conclusion]).toEqual([head('b'), 'maia judge', 'success']);
});

test('a missing report fails the check, naming the gate', async () => {
	const claims = pr(8, 'c'.repeat(40));
	const plan = (await ci('gate.plan', {}, claims)).gates as {
		gate_id: string;
		def_hash: string;
		name: string;
	}[];
	await report(claims, { id: plan[0].gate_id, def_hash: plan[0].def_hash }, 1);
	const r = await ci('gate.finish', { head_sha: head('d') }, claims);
	expect(r.conclusion).toBe('failure');
	expect(r.missing).toEqual(plan.slice(1).map((g) => g.name));
	expect(posted.at(-1)!.summary).toContain(plan[1].name);
});

test('a failing gate fails the check; reports from another run of another commit do not count', async () => {
	const claims = pr(9, 'e'.repeat(40));
	const plan = (await ci('gate.plan', {}, claims)).gates as {
		gate_id: string;
		def_hash: string;
		name: string;
	}[];
	for (const [i, g] of plan.entries())
		await report(claims, { id: g.gate_id, def_hash: g.def_hash }, i === 0 ? 0 : 1);
	const r = await ci('gate.finish', { head_sha: head('f') }, claims);
	expect([r.conclusion, r.failing]).toEqual(['failure', [plan[0].name]]);

	// PR 10 reports nothing of its own: PR 9's verdicts are not its verdicts.
	const r10 = await ci('gate.finish', { head_sha: head('1') }, pr(10, '1'.repeat(40)));
	expect(r10.conclusion).toBe('failure');
	expect(r10.missing.length).toBe(plan.length);
});

test('on a PR the head commit is required; only the runner (role ci) may finish', async () => {
	await expect(ci('gate.finish', {}, pr(11, '2'.repeat(40)))).rejects.toThrow();
	await expect(run('gate.finish', { head_sha: head('3') })).rejects.toThrow();
});

test('the runner finishes every run with gate.finish', () => {
	const src = readFileSync('scripts/gate-runner.ts', 'utf8');
	expect(src).toContain("'gate.finish'");
});
