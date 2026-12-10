// G (I-215) A new delegation to Claude starts its own cloud session, from live's state alone, and the
// cloud worker drives it home. 2026-12-09, Samuel: no local machine in the loop, no second credential
// beside the ones live already holds, and an instant start. So:
//   - delegating an intent to Claude makes live send 'intent-delegated' through the GitHub App
//     (forge.dispatch), once per new delegation; without the App (next, tests) nothing is sent;
//   - the cloud-draft workflow opens the intent's draft PR as the App, from avenMAIA/i-<n> with one
//     empty commit, named for the intent; the Maia cloud worker task fires on that draft;
//   - a PR that needs its worker (a failed check, a conflict, a review asking for changes, a worker
//     gone quiet) is labeled needs-fixing as the App, and the worker fires again to fix it; a person's
//     question (needs-person) holds it; open-pr marks the draft ready when the worker is done;
//   - an intent handed back after a red main or next asks for a fresh draft, so it is fixed forward;
//   - a dispatch GitHub refuses waits in live's outbox and is sent again by its drain (I-249);
//   - a draft that never opened is opened by the sweep: live trusts needs-fixing.yml from main, on its
//     schedule, by hand or after a failed run (I-237), as the cloud runner, which may ask cloud.pending
//     and cloud.prs and nothing else.
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import type { Forge } from '../api/forge';
import type { User } from '../api/identity';
import { branchOf, delegated, draftFor } from '../scripts/cloud-draft';
import { needs, notServedYet, openMissing, QUIET_MS, type PrFacts } from '../scripts/needs-fixing';
import { OpCallError } from '../scripts/state-sync';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { openFor } from '../scripts/open-pr';

const admin: User = { id: 'u-fire', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
let run: (name: string, input: object) => Promise<any>;
let runCi: (name: string, input: object, ci: object) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<unknown[]>;
let stop = async () => {};
let setForge: (f: Forge | null) => void = () => {};

const sent: { event: string; payload: Record<string, unknown> }[] = [];
const recorder = (fail = false): Forge => ({
	check: async () => {},
	pulls: async () => ({}),
	dispatch: async (event, payload) => {
		sent.push({ event, payload });
		if (fail) throw new Error('github /dispatches: 403');
	}
});

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-cloud-worker-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input) => ops.runOp(name, input, admin);
	runCi = (name, input, ci) => ops.runCiOp(name, input, ci as never);
	const { getAdapters } = await import('../api/adapters');
	sql = (q, p = []) => getAdapters().db.query(q, p);
	({ setForge } = await import('../api/forge'));
});
afterEach(() => {
	sent.length = 0;
	setForge(null);
});
afterAll(() => stop());

/** A fresh idea and its name. */
async function idea(title: string) {
	const { id } = (await run('intent.create', { title })) as { id: string };
	const { name } = (await run('intent.get', { intent: id })) as { name: string };
	return { id, name };
}
const titles = async (id: string) =>
	((await run('intent.get', { intent: id })) as { trace: { title: string }[] }).trace.map(
		(t) => t.title
	);

test('a new delegation to Claude asks GitHub for the draft once, naming the intent', async () => {
	setForge(recorder());
	const i = await idea('Fire me');
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(sent).toEqual([
		{ event: 'intent-delegated', payload: { intent: i.id, name: i.name, title: 'Fire me' } }
	]);
	expect(await titles(i.id)).toContain(
		`Cloud worker asked for ${i.name}: its draft PR opens on GitHub`
	);
	// Delegated again while it still is: nothing more. Taken back and delegated anew: once more.
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(sent).toHaveLength(1);
	await run('intent.delegate', { intent: i.id, to: null });
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(sent).toHaveLength(2);
});

test('without the App nothing is asked; a refused dispatch waits in the outbox and is sent later (I-249)', async () => {
	const quiet = await idea('No App here');
	await run('intent.delegate', { intent: quiet.id, to: 'claude' });
	expect(sent).toHaveLength(0);
	expect((await titles(quiet.id)).some((t) => t.startsWith('Cloud worker'))).toBe(false);

	setForge(recorder(true));
	const i = await idea('Refused');
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(await titles(i.id)).toContain(`Cloud worker for ${i.name} waits in the outbox`);
	const { delegate_to } = (await run('intent.get', { intent: i.id })) as { delegate_to: string };
	expect(delegate_to).toBe('claude');

	// GitHub takes writes again: the drain sends the waiting dispatch, once.
	sent.length = 0;
	setForge(recorder());
	await sql(`UPDATE forge_outbox SET not_before = now() WHERE sent_at IS NULL`);
	const { drain } = await import('../api/ops/forge-outbox');
	const { contextFor } = await import('../api/ops');
	expect((await drain(contextFor(admin))).sent).toBe(1);
	expect(sent).toEqual([
		{ event: 'intent-delegated', payload: { intent: i.id, name: i.name, title: 'Refused' } }
	]);
});

/** A gh stand-in: answers by command, records every command and every PR it opens. */
function fakeGh(
	answers: { openPr?: string; branch?: boolean; ahead?: number; draft?: boolean } = {}
) {
	const ran: string[][] = [];
	const opened: Record<string, unknown>[] = [];
	const sh = (cmd: string[]) => {
		ran.push(cmd);
		const c = cmd.join(' ');
		if (c.startsWith('gh pr list')) return { code: 0, out: answers.openPr ?? '', err: '' };
		if (c.includes('git/ref/heads/avenMAIA/'))
			return { code: answers.branch ? 0 : 1, out: '', err: '' };
		if (c.includes('/compare/main...'))
			return { code: 0, out: String(answers.ahead ?? 0), err: '' };
		if (c.includes('git/ref/heads/main')) return { code: 0, out: 'mainsha', err: '' };
		if (c.includes('git/commits/mainsha')) return { code: 0, out: 'treesha', err: '' };
		if (c.includes('POST') && c.includes('/git/commits'))
			return { code: 0, out: 'startsha', err: '' };
		if (c.startsWith('gh pr view')) return { code: 0, out: String(!!answers.draft), err: '' };
		return { code: 0, out: '', err: '' };
	};
	const must = (cmd: string[]) => sh(cmd).out;
	const openPr = async (o: Record<string, unknown>) => (opened.push(o), 77);
	return { gh: { sh, must, openPr }, ran, opened };
}

test('the draft opens from avenMAIA/i-<n> with one empty commit, named for the intent, as a draft', async () => {
	const d = delegated({
		INTENT: '874829f9-2140-4230-8f61-3244fad9c41f',
		NAME: 'i-216',
		TITLE: 'Small claim'
	});
	expect(branchOf(d.name)).toBe('avenMAIA/i-216');
	const f = fakeGh();
	expect(await draftFor(f.gh as never, 'o/r', d)).toBe(77);
	const posts = f.ran.filter((c) => c.includes('POST')).map((c) => c[4]);
	expect(posts).toEqual(['repos/o/r/git/commits', 'repos/o/r/git/refs']);
	expect(f.ran.flat()).toContain('parents[]=mainsha');
	expect(f.ran.flat()).toContain('ref=refs/heads/avenMAIA/i-216');
	expect(f.opened).toEqual([
		expect.objectContaining({
			head: 'avenMAIA/i-216',
			base: 'main',
			title: 'Small claim (I-216)',
			draft: true
		})
	]);
	// Its last PR merged and the intent came back: the branch starts again from main.
	const back = fakeGh({ branch: true, ahead: 0 });
	await draftFor(back.gh as never, 'o/r', d);
	expect(back.ran.map((c) => c.slice(0, 5).join(' '))).toContain(
		'gh api -X PATCH repos/o/r/git/refs/heads/avenMAIA/i-216'
	);
	// A branch with work of its own keeps it.
	const kept = fakeGh({ branch: true, ahead: 2 });
	await draftFor(kept.gh as never, 'o/r', d);
	expect(kept.ran.some((c) => c.includes('-X'))).toBe(false);
	expect(kept.opened).toHaveLength(1);
	// Already open: found, nothing new.
	const again = fakeGh({ openPr: '61' });
	expect(await draftFor(again.gh as never, 'o/r', d)).toBe(61);
	expect(again.opened).toEqual([]);
	for (const bad of [
		{ INTENT: 'x', NAME: 'I-1', TITLE: 't' },
		{ INTENT: d.intent, NAME: '1; rm', TITLE: 't' },
		{ INTENT: d.intent, NAME: 'I-1', TITLE: 'two\nlines' }
	])
		expect(() => delegated(bad)).toThrow();
});

test('open-pr marks the draft ready when the worker is done, and leaves a ready PR as it is', async () => {
	const draft = fakeGh({ openPr: '77', draft: true });
	await openFor(draft.gh as never, { branch: 'avenMAIA/i-216', title: 'T (I-216)', body: 'b' });
	expect(draft.ran.map((c) => c.join(' '))).toContain('gh pr ready 77');
	const ready = fakeGh({ openPr: '78', draft: false });
	await openFor(ready.gh as never, { branch: 'feat/x', title: 'T (I-1)', body: 'b' });
	expect(ready.ran.some((c) => c.join(' ') === 'gh pr ready 78')).toBe(false);
});

type Step = { uses?: string; run?: string; id?: string; env?: Record<string, string> };
type Flow = {
	on: Record<string, { types?: string[]; workflows?: string[] }>;
	jobs: Record<string, { if?: string; steps: Step[] }>;
};
const flow = (f: string) => Bun.YAML.parse(readFileSync(f, 'utf8')) as Flow;
const minted = (s: Step) => s.env?.GH_TOKEN === '${{ steps.app.outputs.token }}';

test('the workflows: live dispatch opens the draft, a PR that needs it is labeled, both as the App', () => {
	const draft = flow('.github/workflows/cloud-draft.yml');
	expect(draft.on.repository_dispatch.types).toEqual(['intent-delegated']);
	const opens = Object.values(draft.jobs).flatMap((j) => j.steps);
	expect(opens.some((s) => s.uses?.startsWith('actions/create-github-app-token@'))).toBe(true);
	expect(opens.filter((s) => s.run?.includes('scripts/cloud-draft.ts')).every(minted)).toBe(true);

	const fix = flow('.github/workflows/needs-fixing.yml');
	// A failed run labels at once, a sweep finds the rest; never a pull_request event, whose job
	// would run the PR's own copy of this workflow with the App's token.
	expect(Object.keys(fix.on).sort()).toEqual(['schedule', 'workflow_dispatch', 'workflow_run']);
	expect(fix.on.workflow_run.workflows).toEqual(['CI', 'Gates']);
	const [job] = Object.values(fix.jobs);
	expect(job.if).toContain("conclusion == 'failure'");
	expect(job.if).toContain("workflow_run.event == 'pull_request'");
	const checkout = job.steps.find((s) => s.uses?.startsWith('actions/checkout@')) as
		(Step & { with?: Record<string, string> }) | undefined;
	expect(checkout?.with?.ref).toBe('main');
	const runs = job.steps.find((s) => s.run?.includes('scripts/needs-fixing.ts'));
	expect(runs && minted(runs)).toBe(true);
	expect(existsSync('.github/workflows/cloud-fix.yml')).toBe(false);
});

const facts = (more: Partial<PrFacts>): PrFacts => ({
	number: 9,
	draft: false,
	labels: [],
	mergeable: 'clean',
	pushedAt: '2026-12-09T10:00:00Z',
	labeledAt: null,
	checks: [{ name: 'ci', conclusion: 'success' }],
	changesRequested: false,
	intent: { name: 'I-216', held: false },
	...more
});

test('the sweep wakes the worker for every way a PR can need it, and only then', () => {
	const now = Date.parse('2026-12-09T10:30:00Z');
	expect(needs(facts({}), now)).toBeNull();
	expect(needs(facts({ checks: [{ name: 'maia judge', conclusion: 'failure' }] }), now)).toBe(
		'maia judge failure'
	);
	expect(needs(facts({ checks: [{ name: 'e2e', conclusion: 'timed_out' }] }), now)).toBe(
		'e2e timed_out'
	);
	expect(needs(facts({ mergeable: 'dirty' }), now)).toBe('it conflicts with main');
	expect(needs(facts({ changesRequested: true }), now)).toBe('a review asked for changes');
	const quiet = now + QUIET_MS;
	expect(needs(facts({ draft: true }), quiet)).toBe('its worker went quiet');
	expect(needs(facts({ draft: true }), now)).toBeNull();
	// Held: a person's question, a label within the hour, a PR live links to no intent (I-237).
	const red = { checks: [{ name: 'ci', conclusion: 'failure' }] };
	expect(needs(facts({ ...red, labels: ['needs-person'] }), now)).toBeNull();
	expect(needs(facts({ ...red, labeledAt: '2026-12-09T10:00:00Z' }), now)).toBeNull();
	expect(needs(facts({ ...red, intent: null }), now)).toBeNull();
});

test('an intent handed back after a red main or next asks for a fresh draft', () => {
	const ci = readFileSync('api/ops/ci.ts', 'utf8');
	const back = ci.slice(ci.indexOf('async function handBack('));
	expect(back.slice(0, back.indexOf('\n}\n'))).toMatch(/startWorker\(ctx, /);
	expect(readFileSync('api/ops/claims.ts', 'utf8')).toMatch(/startWorker\(ctx, /);
});

test('live trusts the sweep from main, on its schedule, by hand or after a run, as the cloud runner only', async () => {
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
	expect(CI_CLOUD_WORKFLOW).toBe(
		'MaiaCityCoop/maia.city/.github/workflows/needs-fixing.yml@refs/heads/main'
	);
	expect((await verify({ event_name: 'schedule' })).runner).toBe('cloud');
	expect((await verify({ event_name: 'workflow_dispatch' })).runner).toBe('cloud');
	// I-237: workflow_run always runs main's copy of the workflow; a failed run asks live too.
	expect((await verify({ event_name: 'workflow_run' })).runner).toBe('cloud');
	await expect(verify({ event_name: 'pull_request', ref: 'refs/pull/5/merge' })).rejects.toThrow();
	await expect(verify({ event_name: 'schedule', ref: 'refs/heads/next' })).rejects.toThrow();
});

const cloudRun = {
	sha: 'a'.repeat(40),
	ref: 'refs/heads/main',
	pr: null,
	event: 'push',
	runId: '7',
	branch: 'main'
};

test('cloud.pending names the delegations still without a draft, and only to the sweep', async () => {
	const ago = (id: string, min: number) =>
		sql(`UPDATE intent SET delegated_at = now() - make_interval(mins => $2) WHERE id = $1`, [
			id,
			min
		]);
	const due = await idea('Draft never opened');
	const fresh = await idea('Just delegated');
	const opened = await idea('Has its PR');
	const held = await idea('A session works on it');
	for (const i of [due, fresh, opened, held])
		await run('intent.delegate', { intent: i.id, to: 'claude' });
	await ago(due.id, 30);
	await ago(opened.id, 30);
	await ago(held.id, 30);
	await sql('UPDATE intent SET pr_number = 4242 WHERE id = $1', [opened.id]);
	await run('intent.claim', { intent: held.id });

	const { intents } = await runCi('cloud.pending', {}, { ...cloudRun, runner: 'cloud' });
	const names = (intents as { name: string }[]).map((i) => i.name);
	expect(names).toContain(due.name);
	for (const not of [fresh, opened, held]) expect(names).not.toContain(not.name);
	expect(intents.find((i: { name: string }) => i.name === due.name)).toEqual({
		id: due.id,
		name: due.name,
		title: 'Draft never opened'
	});
	// Nobody else may ask: not the billing sync, not the gate runner, not a person.
	await expect(runCi('cloud.pending', {}, { ...cloudRun, runner: 'billing' })).rejects.toThrow();
	await expect(runCi('cloud.pending', {}, cloudRun)).rejects.toThrow();
	await expect(run('cloud.pending', {})).rejects.toThrow();
});

test('the sweep opens every missing draft, and the job may ask live for them', async () => {
	const f = fakeGh();
	const lines = await openMissing(f.gh as never, 'o/r', [
		{ id: '874829f9-2140-4230-8f61-3244fad9c41f', name: 'I-216', title: 'Small claim' }
	]);
	expect(lines).toEqual(['I-216: draft #77 (it had none)']);
	expect(f.opened).toEqual([
		expect.objectContaining({ head: 'avenMAIA/i-216', title: 'Small claim (I-216)', draft: true })
	]);
	const [job] = Object.values(flow('.github/workflows/needs-fixing.yml').jobs) as {
		permissions?: Record<string, string>;
	}[];
	expect(job.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
	// Before the release that carries it, live refuses the op or the workflow: the sweep goes on.
	expect(notServedYet(new OpCallError('cloud.pending', 404, 'unknown_op'))).toBe(true);
	expect(notServedYet(new OpCallError('cloud.pending', 401, 'untrusted: workflow'))).toBe(true);
	// Anything else is a real failure.
	expect(notServedYet(new OpCallError('cloud.pending', 401, 'untrusted: event'))).toBe(false);
	expect(notServedYet(new OpCallError('cloud.pending', 500, 'internal'))).toBe(false);
	expect(notServedYet(new Error('boom'))).toBe(false);
});
