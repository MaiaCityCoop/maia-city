// G (I-68) A promotion never re-runs CI on a tested tree, and only the judge says it was tested.
// 2026-12-07: every promotion PR into next and into live ran the full CI (about 2 minutes plus
// e2e) on a tree CI had already passed on main. Now CI on main reports its pass (ci.passed, no
// input) with a token trusted only from ci.yml on main; the judge records the tree it asks GitHub
// for and posts 'maia ci' on that commit, the next promotion's head. A push to next asks the judge
// to carry it (ci.carry): 'maia ci' on the next commit, success only for a tree CI passed. CI
// runs on PRs into main only, and reconcile expects runs only there.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import type { CiClaims } from '../api/ci';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let verify: (claims: Record<string, unknown>) => Promise<CiClaims>;
let stop = async () => {};
const checks: { sha: string; name: string; conclusion: string }[] = [];
const commits = new Map<string, { tree: string; parents: string[] }>();

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-cionce-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
	const { setForge } = await import('../api/forge');
	setForge({
		check: async (c) => void checks.push({ sha: c.sha, name: c.name, conclusion: c.conclusion }),
		pulls: async () => ({}),
		commit: async (sha: string) => {
			const c = commits.get(sha);
			if (!c) throw new Error('unknown commit');
			return c;
		}
	});
	const { CI_AUDIENCE, CI_ISSUER, useCiKeys, verifyCiToken } = await import('../api/ci');
	const { publicKey, privateKey } = await generateKeyPair('RS256');
	const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
	useCiKeys(createLocalJWKSet({ keys: [jwk] }));
	verify = async (claims) =>
		verifyCiToken(
			`Bearer ${await new SignJWT(claims)
				.setProtectedHeader({ alg: 'RS256', kid: 'k1' })
				.setIssuer(CI_ISSUER)
				.setAudience(CI_AUDIENCE)
				.setIssuedAt()
				.setExpirationTime('5m')
				.sign(privateKey)}`
		);
});
afterAll(() => stop());

let n = 0;
function commit(tree: string, parents: string[] = []) {
	const sha = (++n).toString(16).padStart(40, 'c');
	commits.set(sha, { tree: tree.padEnd(40, '0'), parents });
	return sha;
}
const WF = 'MaiaCityCoop/maia.city/.github/workflows';
const ciRun = (sha: string, more: Record<string, unknown> = {}) => ({
	repository: 'MaiaCityCoop/maia.city',
	job_workflow_ref: `${WF}/ci.yml@refs/heads/main`,
	event_name: 'push',
	ref: 'refs/heads/main',
	sha,
	run_id: `ci${sha}`,
	...more
});
const runnerPush = (sha: string, branch: 'main' | 'next'): CiClaims => ({
	sha,
	ref: `refs/heads/${branch}`,
	pr: null,
	event: 'push',
	branch,
	runId: `g${sha}`
});
const posted = (sha: string) =>
	checks.filter((c) => c.sha === sha && c.name === 'maia ci').map((c) => c.conclusion);

test('CI on main is trusted for its pass; CI anywhere else is not', async () => {
	const sha = 'a'.repeat(40);
	expect(await verify(ciRun(sha))).toMatchObject({ sha, ref: 'refs/heads/main', runner: 'ci' });
	for (const event_name of ['workflow_dispatch', 'schedule'])
		expect((await verify(ciRun(sha, { event_name }))).runner).toBe('ci');
	const refused = [
		ciRun(sha, { event_name: 'pull_request', ref: 'refs/pull/7/merge' }),
		ciRun(sha, { job_workflow_ref: `${WF}/ci.yml@refs/pull/7/merge`, ref: 'refs/pull/7/merge' }),
		ciRun(sha, { event_name: 'merge_group', ref: `refs/heads/gh-readonly-queue/main/pr-7-${sha}` }),
		ciRun(sha, { ref: 'refs/heads/next', job_workflow_ref: `${WF}/ci.yml@refs/heads/next` }),
		ciRun(sha, { job_workflow_ref: `${WF}/ci.yml@refs/heads/feature`, ref: 'refs/heads/feature' })
	];
	for (const c of refused) await expect(verify(c)).rejects.toThrow(/untrusted/);
});

test("CI's token reaches only ci.passed, and the gate runner's never does", async () => {
	const m = commit('only');
	const fromCi = await verify(ciRun(m));
	await expect(ci('gate.plan', {}, fromCi)).rejects.toThrow(/forbidden/);
	await expect(ci('gate.finish', {}, fromCi)).rejects.toThrow(/forbidden/);
	await expect(ci('ci.passed', {}, runnerPush(m, 'main'))).rejects.toThrow(/forbidden/);
	// The run cannot claim a tree: the input is empty.
	await expect(ci('ci.passed', { tree: 'x' }, fromCi)).rejects.toThrow(/bad_input/);
});

test('a CI pass on main is posted on that commit, the next promotion head', async () => {
	const m = commit('t1', [commit('t0')]);
	const r = await ci('ci.passed', {}, await verify(ciRun(m)));
	expect(r).toMatchObject({ commit: m, tree: 't1'.padEnd(40, '0') });
	expect(posted(m)).toEqual(['success']);
});

test('a push to next carries the pass to its merge commit when the tree matches', async () => {
	const m = commit('t2', [commit('t1')]);
	await ci('ci.passed', {}, await verify(ciRun(m)));
	const nx = commit('t2', [commit('told'), m]);
	expect((await ci('ci.carry', {}, runnerPush(nx, 'next'))).pass).toBe(true);
	expect(posted(nx)).toEqual(['success']);
});

test('a tree CI never passed gets a failing check, and carry is for next only', async () => {
	const nx = commit('untested', [commit('t2')]);
	expect((await ci('ci.carry', {}, runnerPush(nx, 'next'))).pass).toBe(false);
	expect(posted(nx)).toEqual(['failure']);
	await expect(ci('ci.carry', {}, runnerPush(commit('t2'), 'main'))).rejects.toThrow(/next_only/);
});

type Wf = {
	on: { pull_request?: { branches: string[] } };
	permissions?: Record<string, string>;
	jobs: Record<
		string,
		{ needs?: string | string[]; if?: string; permissions?: Record<string, string> }
	>;
};
const wf = (f: string) =>
	Bun.YAML.parse(readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), 'utf8')) as Wf;

test('CI runs on PRs into main only, and a separate job reports the pass from main', () => {
	const w = wf('ci.yml');
	expect(w.on.pull_request?.branches).toEqual(['main']);
	expect(w.permissions?.['id-token']).toBeUndefined();
	expect(w.jobs.ci.permissions?.['id-token']).toBeUndefined();
	const report = Object.values(w.jobs).find((j) => j.permissions?.['id-token'] === 'write');
	expect(report?.needs).toEqual('ci');
	expect(report?.if ?? '').toContain('refs/heads/main');
	const runner = readFileSync(new URL('../scripts/gate-runner.ts', import.meta.url), 'utf8');
	expect(runner).toContain("'ci.carry'");
});

test('reconcile expects runs only on PRs into main', async () => {
	const { reconcile } = await import('../scripts/reconcile');
	const now = 100 * 60_000;
	const actions = reconcile(
		{
			now,
			branches: [],
			prs: [
				{ number: 90, sha: 'e'.repeat(40), at: 0, base: 'next' },
				{ number: 91, sha: 'f'.repeat(40), at: 0, base: 'main' }
			],
			runs: [],
			served: []
		} as Parameters<typeof reconcile>[0],
		{ graceMs: 60_000, hungMs: 45 * 60_000 }
	);
	expect(actions).toEqual([{ do: 'reopen', pr: 91 }]);
});
