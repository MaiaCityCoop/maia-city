// G (I-95) The next stage takes 60 seconds. 2026-12-07 its median was 240 s: about 110 s waiting
// for next to serve the new commit (the runner polled with backoff up to 30 s, the deploy's health
// check never looked at the commit) and about 100 s measuring gates that had already passed on the
// same tree, because one new gate made the judge reuse nothing. Now the judge reuses every gate that
// still passes for the same tree, version and baseline and asks only for the rest; the runner
// measures only those and polls next every 2 s; the deploy waits until /health serves its commit.
// Stage durations and the smoke check depend on the environment and are never reused: they are not
// planned gates.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';
import { activeGate } from '../test/helpers/active-gate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
const admin: User = { id: 'u-fast', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
const commits = new Map<string, { tree: string; parents: string[] }>();

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-fast-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
	const { setForge } = await import('../api/forge');
	setForge({
		check: async () => {},
		pulls: async () => ({}),
		commit: async (sha: string) => {
			const c = commits.get(sha);
			if (!c) throw new Error('unknown commit');
			return c;
		}
	});
});
afterAll(() => stop());

let n = 0;
function commit(tree: string, parents: string[] = []) {
	const sha = (++n).toString(16).padStart(40, 'a');
	commits.set(sha, { tree: tree.padEnd(40, '0'), parents });
	return sha;
}
const push = (sha: string, branch: 'main' | 'next'): CiClaims => ({
	sha,
	ref: `refs/heads/${branch}`,
	pr: null,
	event: 'push',
	branch,
	runId: `run-${branch}-${sha}`
});
const gate = (title: string, runner = 'test', path = `gates/${title}.test.ts`) =>
	activeGate(admin, {
		title,
		runner,
		strength: runner === 'test' ? 'tested' : 'measured',
		scope: 'global',
		spec: { path },
		rule: runner === 'duration' ? '<= 300' : '== 1',
		source: { base64: Buffer.from(`// ${title}`).toString('base64') }
	});
type Planned = { gate_id: string; def_hash: string; name: string; runner: string };
const plan = async (c: CiClaims) => (await ci('gate.plan', {}, c)).gates as Planned[];
const report = (c: CiClaims, gates: Planned[]) =>
	Promise.all(
		gates.map((g) => ci('gate.report', { gate_id: g.gate_id, def_hash: g.def_hash, value: 1 }, c))
	);

test('one new gate: next reuses every other gate of the tree and measures only the new one', async () => {
	await gate('fast-alpha');
	await gate('fast-beta');
	const m = commit('t1', [commit('t0')]);
	await report(push(m, 'main'), await plan(push(m, 'main')));
	const fresh = await gate('fast-gamma');
	const nx = push(commit('t1', [commit('told'), m]), 'next');
	const r = await ci('gate.reuse', {}, nx);
	const freshName = (await plan(nx)).find((g) => g.gate_id === fresh.id)!.name;
	expect(r.missing).toEqual([freshName]);
	expect(r.verdicts.length).toBeGreaterThanOrEqual(2);
	expect(r.verdicts.every((v: { pass: boolean }) => v.pass)).toBe(true);
	// Measuring only the missing gate is enough for the run's check.
	await report(
		nx,
		(await plan(nx)).filter((g) => g.gate_id === fresh.id)
	);
	expect((await ci('gate.finish', {}, nx)).conclusion).toBe('success');
});

test('environment-dependent checks are never reused: stage durations are not planned', async () => {
	const d = await gate('next stage', 'duration', 'stage/next');
	const nx = push(commit('t2'), 'next');
	expect((await plan(nx)).map((g) => g.gate_id)).not.toContain(d.id);
	expect(
		(await ci('gate.reuse', {}, nx)).verdicts.map((v: { gate_id: string }) => v.gate_id)
	).not.toContain(d.id);
});

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the runner polls next every 2 s and measures only what the judge asks for', () => {
	const runner = read('../scripts/gate-runner.ts');
	const wait = runner.slice(runner.indexOf('async function waitServed'));
	expect(wait.slice(0, wait.indexOf('\n}\n'))).toMatch(/baseMs: 2_000, maxMs: 2_000/);
	const body = (fn: string) => {
		const from = runner.slice(runner.indexOf(fn));
		return from.slice(0, from.indexOf('\n}\n'));
	};
	// Push runs and the PR's plan and report jobs all measure what the judge did not reuse.
	expect(body('function afterReuse')).toMatch(/\.missing/);
	expect(body('async function measureGates')).toMatch(/afterReuse\(/);
	expect(runner.match(/afterReuse\(plan\.gates, await reuse\(\)\)/g)?.length).toBe(2);
	expect(runner).toMatch(
		/plan\.gates = plan\.gates\.filter\(\(g\) => r\.missing\.includes\(g\.name\)\)/
	);
});

test('the deploy waits until /health serves its own commit, checking every 2 s', () => {
	const action = read('../.github/actions/deploy-env/action.yml');
	const health = action.slice(action.indexOf('- name: Health check'));
	const step = health.slice(0, health.indexOf('\n    - name:', 1));
	expect(step).toMatch(/\.commit/);
	expect(step).toContain('github.sha');
	expect(step).toMatch(/sleep 2\b/);
});
