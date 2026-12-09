// G (I-237) Every intent PR runs one lifecycle, whoever opened it.
// Samuel, 2026-12-09: "the same clean single source of truth flow for the whole lifecycle". I-234's
// PR (#538, fix/i-234-intent-page-cache, opened by a local session) had no one to wake it when CI
// went red: the sweep only looked at avenMAIA/ branches. Live's link of an intent to its PR
// (intent.pr_number) decides instead, and its claim lease says whether someone is already at work:
//   - cloud.prs tells the sweep, and only the sweep, which open PRs live links to an intent and
//     whether a session holds that intent's lease;
//   - needs() wakes a worker for a linked PR whatever its branch, never for an unlinked one, a held
//     one or one that waits on a person;
//   - a failed CI or Gates run of any PR reaches the script, which asks live the same question
//     (live trusts the sweep's workflow_run from main);
//   - the worker's instructions are a file in the repository, and they do not stop on the branch.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { User } from '../api/identity';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { needs, type PrFacts } from '../scripts/needs-fixing';

const admin: User = { id: 'u-any', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
let run: (name: string, input: object) => Promise<any>;
let runCi: (name: string, input: object, ci: object) => Promise<any>;
let stop = async () => {};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-any-intent-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input) => ops.runOp(name, input, admin);
	runCi = (name, input, ci) => ops.runCiOp(name, input, ci as never);
});
afterAll(() => stop());

const now = Date.parse('2026-12-09T10:30:00Z');
const red = [{ name: 'ci', conclusion: 'failure' }];
const pr = (more: Partial<PrFacts>): PrFacts => ({
	number: 538,
	draft: false,
	labels: [],
	mergeable: 'clean',
	pushedAt: '2026-12-09T10:00:00Z',
	labeledAt: null,
	checks: red,
	changesRequested: false,
	intent: { name: 'I-234', held: false },
	...more
});

test('a red PR live links to an intent wakes a worker, whoever opened it', () => {
	expect(needs(pr({}), now)).toBe('ci failure');
	expect(needs(pr({ mergeable: 'dirty', checks: [] }), now)).toBe('it conflicts with main');
});

test('no intent, a held lease or a person waited on: nobody is woken', () => {
	expect(needs(pr({ intent: null }), now)).toBeNull();
	expect(needs(pr({ intent: { name: 'I-234', held: true } }), now)).toBeNull();
	expect(needs(pr({ labels: ['needs-person'] }), now)).toBeNull();
});

const cloudRun = {
	sha: 'a'.repeat(40),
	ref: 'refs/heads/main',
	pr: null,
	event: 'push',
	runId: '7',
	branch: 'main'
};

test('cloud.prs names the intent behind each PR and whether its lease is held, only to the sweep', async () => {
	const make = async (title: string, pr_number: number) => {
		const { id } = (await run('intent.create', { title })) as { id: string };
		await run('intent.update', { intent: id, pr_number });
		const { name } = (await run('intent.get', { intent: id })) as { name: string };
		return { id, name };
	};
	const free = await make('Opened by a local session', 9538);
	const held = await make('A session works on it', 9539);
	await run('intent.claim', { intent: held.id });

	const ask = { prs: [9538, 9539, 9540] };
	const { prs } = await runCi('cloud.prs', ask, { ...cloudRun, runner: 'cloud' });
	expect(prs).toEqual([
		{ pr_number: 9538, id: free.id, name: free.name, held: false },
		{ pr_number: 9539, id: held.id, name: held.name, held: true }
	]);
	await expect(runCi('cloud.prs', ask, { ...cloudRun, runner: 'billing' })).rejects.toThrow();
	await expect(runCi('cloud.prs', ask, cloudRun)).rejects.toThrow();
	await expect(run('cloud.prs', ask)).rejects.toThrow();
});

test('live trusts a failed run reaching the sweep from main, and the workflow lets any PR through', async () => {
	const { CI_AUDIENCE, CI_ISSUER, CI_CLOUD_WORKFLOW, useCiKeys, verifyCiToken } =
		await import('../api/ci');
	const { publicKey, privateKey } = await generateKeyPair('RS256');
	useCiKeys(
		createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k', alg: 'RS256' }] })
	);
	const token = (claims: Record<string, unknown>) =>
		new SignJWT({
			repository: 'MaiaCityCoop/maia.city',
			job_workflow_ref: CI_CLOUD_WORKFLOW,
			sha: 'a'.repeat(40),
			run_id: '7',
			ref: 'refs/heads/main',
			...claims
		})
			.setProtectedHeader({ alg: 'RS256', kid: 'k' })
			.setIssuer(CI_ISSUER)
			.setAudience(CI_AUDIENCE)
			.setIssuedAt()
			.setExpirationTime('5m')
			.sign(privateKey);
	const verify = async (c: Record<string, unknown>) => verifyCiToken(`Bearer ${await token(c)}`);
	expect((await verify({ event_name: 'workflow_run' })).runner).toBe('cloud');
	await expect(verify({ event_name: 'workflow_run', ref: 'refs/heads/x' })).rejects.toThrow();

	const flow = readFileSync('.github/workflows/needs-fixing.yml', 'utf8');
	const script = readFileSync('scripts/needs-fixing.ts', 'utf8');
	for (const text of [flow, script]) expect(text).not.toContain("'avenMAIA/'");
	expect(script).toContain("'cloud.prs'");
});

test("the worker's instructions ship in the repository and follow live's link, not the branch", () => {
	const worker = readFileSync('cloud/worker.md', 'utf8');
	expect(worker).not.toMatch(/does not start with avenMAIA\//);
	for (const step of ['intent.claim', 'brain.wake', 'brain.handoff', 'scripts/pr.ts', 'pr_number'])
		expect(worker).toContain(step);
});
