// G (I-59) PRs merge through GitHub's merge queue. The CI and gate workflows run on merge_group,
// the judge trusts the pinned runner on a merge-queue ref of main (refs/heads/gh-readonly-queue/
// main/pr-N-<sha>) and plans for that PR's intent, a queue run never moves a baseline, and a hung
// end-to-end run times out instead of holding the queue.
import { beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
	createLocalJWKSet,
	exportJWK,
	generateKeyPair,
	SignJWT,
	type JWK,
	type JWTVerifyGetKey
} from 'jose';
import { activeGate } from '../test/helpers/active-gate';
import type { User } from '../api/identity';
import { b64, claims, gateDef } from '../test/helpers/fixtures';
import { useLocal } from '../test/helpers/local';

let ci: any;
let sign: (payload: Record<string, unknown>) => Promise<string>;
let keys: JWTVerifyGetKey;
const person: User = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	ci = await import('../api/ci');
	const { publicKey, privateKey } = await generateKeyPair('RS256');
	const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
	keys = createLocalJWKSet({ keys: [jwk] });
	sign = (payload) =>
		new SignJWT(payload)
			.setProtectedHeader({ alg: 'RS256', kid: 'k1' })
			.setIssuer(ci.CI_ISSUER)
			.setAudience(ci.CI_AUDIENCE)
			.setIssuedAt()
			.setExpirationTime('5m')
			.sign(privateKey);
});
const { run, ci: runCi } = useLocal('gate-queue', { as: person });

const sha = 'c'.repeat(40);
const queueRef = `refs/heads/gh-readonly-queue/main/pr-42-${'d'.repeat(40)}`;
const token = (more: Record<string, unknown> = {}) => ({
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
	expect(await verify(token())).toEqual({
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
		await expect(verify(token({ ref }))).rejects.toThrow(/untrusted/);
});

test("a queue run plans the PR's own gates and never moves a baseline", async () => {
	const i = await run('intent.create', { title: 'Queued work' });
	await run('intent.update', { intent: i.id, pr_number: 42 });
	const g = await activeGate(
		person,
		gateDef('gates/queued.ts', {
			title: 'Queued gate',
			runner: 'metric',
			rule: '<= 10',
			source: { base64: b64('console.log(1)') }
		})
	);
	await run('intent.require', { intent: i.id, gate: g.id });
	const c = claims.pr(42, sha, { ref: queueRef, event: 'merge_group', runId: '9' });
	const plan = (await runCi('gate.plan', {}, c)) as { gates: { gate_id: string }[] };
	expect(plan.gates.map((x: { gate_id: string }) => x.gate_id)).toContain(g.id);
	const v = (await runCi('gate.report', { gate_id: g.id, def_hash: g.def_hash, value: 2 }, c)) as {
		pass: boolean;
		tightened: boolean;
	};
	expect([v.pass, v.tightened]).toEqual([true, false]);
	await expect(runCi('state.merged', { pr: 42 }, c)).rejects.toThrow();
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
