// G (I-59) PRs merge through GitHub's merge queue. The CI and gate workflows run on merge_group,
// the judge trusts the pinned runner on a merge-queue ref of main (refs/heads/gh-readonly-queue/
// main/pr-N-<sha>) and plans for that PR's intent, a queue run never moves a baseline, and a hung
// end-to-end run times out instead of holding the queue.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
	createLocalJWKSet,
	exportJWK,
	generateKeyPair,
	SignJWT,
	type JWK,
	type JWTVerifyGetKey
} from 'jose';
import type { CiClaims } from '../api/ci';
import { activeGate } from '../test/helpers/active-gate';
import type { User } from '../api/identity';

let ci: any;
let run: (name: string, input?: object) => Promise<any>;
let sign: (claims: Record<string, unknown>) => Promise<string>;
let keys: JWTVerifyGetKey;
let stop = async () => {};
const person: User = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	ci = await import('../api/ci');
	const { publicKey, privateKey } = await generateKeyPair('RS256');
	const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
	keys = createLocalJWKSet({ keys: [jwk] });
	sign = (claims) =>
		new SignJWT(claims)
			.setProtectedHeader({ alg: 'RS256', kid: 'k1' })
			.setIssuer(ci.CI_ISSUER)
			.setAudience(ci.CI_AUDIENCE)
			.setIssuedAt()
			.setExpirationTime('5m')
			.sign(privateKey);
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-queue-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, person);
});
afterAll(() => stop());

const sha = 'c'.repeat(40);
const queueRef = `refs/heads/gh-readonly-queue/main/pr-42-${'d'.repeat(40)}`;
const claims = (more: Record<string, unknown> = {}) => ({
	repository: 'MaiaCityCoop/maia.city',
	job_workflow_ref: 'MaiaCityCoop/maia.city/.github/workflows/gate-runner.yml@refs/heads/main',
	event_name: 'merge_group',
	ref: queueRef,
	sha,
	run_id: '9',
	...more
});
const verify = async (c: Record<string, unknown>) =>
	ci.verifyCiToken(`Bearer ${await sign(c)}`, keys);

test('the pinned runner on a merge-queue ref of main is trusted, with the PR from the ref', async () => {
	expect(await verify(claims())).toEqual({
		sha,
		ref: queueRef,
		pr: 42,
		event: 'merge_group',
		runId: '9'
	});
});

test('other merge-queue refs and branches are refused', async () => {
	for (const ref of [
		`refs/heads/gh-readonly-queue/next/pr-42-${'d'.repeat(40)}`,
		'refs/heads/gh-readonly-queue/main/pr-x',
		'refs/heads/main',
		'refs/pull/42/merge'
	])
		await expect(verify(claims({ ref }))).rejects.toThrow(/untrusted/);
});

test("a queue run plans the PR's own gates and never moves a baseline", async () => {
	const { runCiOp } = await import('../api/ops');
	const i = await run('intent.create', { title: 'Queued work' });
	await run('intent.update', { intent: i.id, pr_number: 42 });
	const g = await activeGate(person, {
		title: 'Queued gate',
		runner: 'metric',
		spec: { path: 'gates/queued.ts' },
		rule: '<= 10',
		strength: 'measured',
		source: { base64: Buffer.from('console.log(1)').toString('base64') }
	});
	await run('intent.require', { intent: i.id, gate: g.id });
	const c: CiClaims = { sha, ref: queueRef, pr: 42, event: 'merge_group', runId: '9' };
	const plan = (await runCiOp('gate.plan', {}, c)) as { gates: { gate_id: string }[] };
	expect(plan.gates.map((x: { gate_id: string }) => x.gate_id)).toContain(g.id);
	const v = (await runCiOp(
		'gate.report',
		{ gate_id: g.id, def_hash: g.def_hash, value: 2 },
		c
	)) as {
		pass: boolean;
		tightened: boolean;
	};
	expect([v.pass, v.tightened]).toEqual([true, false]);
	await expect(runCiOp('state.merged', { pr: 42 }, c)).rejects.toThrow();
});

type Wf = {
	on: Record<string, unknown>;
	jobs: Record<
		string,
		{
			'timeout-minutes'?: number;
			steps: { name?: string; run?: string; 'timeout-minutes'?: number }[];
		}
	>;
};
const wf = (f: string) => Bun.YAML.parse(readFileSync(`.github/workflows/${f}`, 'utf8')) as Wf;

test('CI and the gates run on merge_group', () => {
	expect(Object.keys(wf('ci.yml').on)).toContain('merge_group');
	expect(Object.keys(wf('gates.yml').on)).toContain('merge_group');
});

test('a hung end-to-end run times out instead of holding the queue', () => {
	// I-96: the lanes and the end-to-end test are two jobs; both end by themselves.
	const { lanes, e2e } = wf('ci.yml').jobs;
	for (const job of [lanes, e2e]) expect(job['timeout-minutes']).toBeLessThanOrEqual(30);
	const step = e2e.steps.find((s) => (s.run ?? '').includes('test:e2e'));
	expect(step?.['timeout-minutes']).toBeLessThanOrEqual(15);
});
