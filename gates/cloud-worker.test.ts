// G (I-215, I-285) A new delegation to Claude starts its own cloud session, from live's state alone,
// and live is the only one that starts a cloud worker. 2026-12-09, Samuel: no local machine in the
// loop, no second credential, an instant start. 2026-12-10 (I-285): a worker also started when
// GitHub told the task directly (a draft opened, a needs-fixing label), past live's budget and its
// trace; now every start is a fire live counted and traced. So:
//   - delegating an intent to Claude fires the Maia cloud worker task once from live, naming the
//     intent; nothing is dispatched to GitHub, even where live can reach it;
//   - without the task's token no worker starts and the intent says so; a refused fire waits in
//     live's outbox and is sent again by its drain (I-249);
//   - at most one start waits per intent, and none fires while a session holds the intent (the
//     board, 2026-12-10: one burst made 10 sessions for 9 claims);
//   - no GitHub path starts a worker: the cloud-draft and needs-fixing workflows and their scripts
//     are gone, no workflow listens for a delegation, live trusts no 'cloud' runner and serves no
//     op to one, and the outbox has no label write;
//   - a PR that needs its worker (a failed check, a conflict, a review asking for changes, a worker
//     gone quiet) wakes it with a fire naming the intent, the PR and why; a person's question
//     (needs-person) holds it; pr.ts marks a draft ready when the worker is done;
//   - an intent handed back after a red main or next starts its worker again, so it is fixed forward;
//   - the worker's instructions read a start and a wake, and no GitHub event or label.
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { Fire } from '../api/cloud-worker';
import type { Forge } from '../api/forge';
import type { User } from '../api/identity';
import { needs, QUIET_MS, type PrFacts } from '../api/stall';
import { openFor } from '../scripts/open-pr';

const admin: User = { id: 'u-fire', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
let run: (name: string, input: object) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<unknown[]>;
let stop = async () => {};
let setForge: (f: Forge | null) => void = () => {};
let setFire: (f: Fire | null) => void = () => {};

const fired: string[] = [];
const dispatched: string[] = [];
let refuse = false;
const fire: Fire = async (text) => {
	fired.push(text);
	if (refuse) throw new Error('claude /fire: 429');
};
const forge: Forge = {
	check: async () => {},
	pulls: async () => ({}),
	dispatch: async (event) => void dispatched.push(event)
};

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
	const { getAdapters } = await import('../api/adapters');
	sql = (q, p = []) => getAdapters().db.query(q, p);
	({ setForge } = await import('../api/forge'));
	({ setFire } = await import('../api/cloud-worker'));
});
afterEach(() => {
	fired.length = 0;
	dispatched.length = 0;
	refuse = false;
	setForge(null);
	setFire(null);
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

test('a new delegation to Claude fires the task once, naming the intent; GitHub is never asked', async () => {
	setForge(forge);
	setFire(fire);
	const i = await idea('Fire me');
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(fired).toHaveLength(1);
	expect(fired[0]).toContain(`Start intent ${i.name} (${i.id})`);
	expect(dispatched).toEqual([]);
	expect(await titles(i.id)).toContain(`Cloud worker started for ${i.name}: live fired its task`);
	// Delegated again while it still is: nothing more. Taken back and delegated anew: once more.
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(fired).toHaveLength(1);
	await run('intent.delegate', { intent: i.id, to: null });
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(fired).toHaveLength(2);
	expect(dispatched).toEqual([]);
});

test('without the task token no worker starts and the intent says so; a refused fire waits in the outbox', async () => {
	setForge(forge);
	const quiet = await idea('No task token here');
	await run('intent.delegate', { intent: quiet.id, to: 'claude' });
	expect(fired).toEqual([]);
	expect(dispatched).toEqual([]);
	expect(await titles(quiet.id)).toContain(`No cloud worker can start for ${quiet.name}`);

	setFire(fire);
	refuse = true;
	const i = await idea('Refused');
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(await titles(i.id)).toContain(`Cloud worker for ${i.name} waits in the outbox`);
	const { delegate_to } = (await run('intent.get', { intent: i.id })) as { delegate_to: string };
	expect(delegate_to).toBe('claude');

	// The task takes fires again: the drain sends the waiting one, once.
	fired.length = 0;
	refuse = false;
	await sql(`UPDATE forge_outbox SET not_before = now() WHERE sent_at IS NULL`);
	const { drain } = await import('../api/ops/forge-outbox');
	const { contextFor } = await import('../api/ops');
	expect((await drain(contextFor(admin))).sent).toBe(1);
	expect(fired).toHaveLength(1);
	expect(fired[0]).toContain(i.id);
	expect(dispatched).toEqual([]);
});

test('at most one start waits per intent, and none fires while a session holds the intent', async () => {
	setFire(fire);
	refuse = true;
	const i = await idea('Waits once');
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	const { startWorker } = await import('../api/ops/worker');
	const { contextFor } = await import('../api/ops');
	const ctx = contextFor(admin);
	// A hand-back or a freed need starts it again while the first start still waits: nothing more.
	await startWorker(ctx, { id: i.id, name: i.name, title: 'Waits once' });
	// One start, asked of each worker task at most once (I-287: a refusing task hands it on).
	expect(new Set(fired).size).toBe(1);
	expect((await titles(i.id)).filter((t) => t.includes('waits in the outbox'))).toHaveLength(1);
	expect(
		await sql(`SELECT 1 FROM forge_outbox WHERE key = 'fire:' || $1 AND sent_at IS NULL`, [i.id])
	).toHaveLength(1);

	// A session holds the intent: it is at work, so live starts no second one.
	refuse = false;
	fired.length = 0;
	const held = await idea('Held');
	await run('intent.claim', { intent: held.id });
	await startWorker(ctx, { id: held.id, name: held.name, title: 'Held' });
	expect(fired).toEqual([]);
	expect((await titles(held.id)).some((t) => t.startsWith('Cloud worker'))).toBe(false);
});

const WF = '.github/workflows';

test('no GitHub path starts a worker: the draft and label workflows, their scripts and runner are gone', async () => {
	for (const f of [
		`${WF}/cloud-draft.yml`,
		`${WF}/needs-fixing.yml`,
		`${WF}/cloud-fix.yml`,
		'scripts/cloud-draft.ts',
		'scripts/needs-fixing.ts'
	])
		expect(existsSync(f)).toBe(false);
	for (const f of readdirSync(WF)) {
		const text = readFileSync(`${WF}/${f}`, 'utf8');
		expect(text).not.toContain('intent-delegated');
		expect(text).not.toContain('needs-fixing');
	}
	// Live asks GitHub for no draft, and labels no PR to wake anyone.
	for (const f of ['api/ops/worker.ts', 'api/ops/stall-sweep.ts', 'api/ops/forge-outbox.ts'])
		expect(readFileSync(f, 'utf8')).not.toMatch(/intent-delegated|kind: 'label'|needs-fixing/);
	const { ADAPTERS } = await import('../api/actors');
	expect(ADAPTERS.github as readonly string[]).not.toContain('label');
	// No runner of the old sweep: live trusts none, and serves no op to one.
	const groups = JSON.parse(readFileSync('api/access/groups.json', 'utf8'));
	expect(Object.keys(groups.runners)).not.toContain('cloud');
	expect(readFileSync('api/ci.ts', 'utf8')).not.toContain('needs-fixing.yml');
	await expect(run('cloud.pending', {})).rejects.toThrow();
	await expect(run('cloud.prs', { prs: [1] })).rejects.toThrow();
});

/** A gh stand-in: answers by command, records every command. */
function fakeGh(answers: { openPr?: string; draft?: boolean } = {}) {
	const ran: string[][] = [];
	const sh = (cmd: string[]) => {
		ran.push(cmd);
		const c = cmd.join(' ');
		if (c.startsWith('gh pr list')) return { code: 0, out: answers.openPr ?? '', err: '' };
		if (c.startsWith('gh pr view')) return { code: 0, out: String(!!answers.draft), err: '' };
		return { code: 0, out: '', err: '' };
	};
	const must = (cmd: string[]) => sh(cmd).out;
	const openPr = async () => 77;
	return { gh: { sh, must, openPr }, ran };
}

test('pr.ts marks a draft ready when the worker is done, and leaves a ready PR as it is', async () => {
	const draft = fakeGh({ openPr: '77', draft: true });
	await openFor(draft.gh as never, { branch: 'avenMAIA/i-216', title: 'T (I-216)', body: 'b' });
	expect(draft.ran.map((c) => c.join(' '))).toContain('gh pr ready 77');
	const ready = fakeGh({ openPr: '78', draft: false });
	await openFor(ready.gh as never, { branch: 'feat/x', title: 'T (I-1)', body: 'b' });
	expect(ready.ran.some((c) => c.join(' ') === 'gh pr ready 78')).toBe(false);
});

const facts = (more: Partial<PrFacts>): PrFacts => ({
	number: 9,
	draft: false,
	labels: [],
	mergeable: 'clean',
	pushedAt: '2026-12-09T10:00:00Z',
	wokenAt: null,
	checks: [{ name: 'ci', conclusion: 'success' }],
	changesRequested: false,
	intent: { name: 'I-216', held: false },
	...more
});

test('a PR wakes its worker for every way it can need it, and only then', () => {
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
	// Held: a person's question, a fire within the hour, a PR live links to no intent (I-237).
	const red = { checks: [{ name: 'ci', conclusion: 'failure' }] };
	expect(needs(facts({ ...red, labels: ['needs-person'] }), now)).toBeNull();
	expect(needs(facts({ ...red, wokenAt: '2026-12-09T10:00:00Z' }), now)).toBeNull();
	expect(needs(facts({ ...red, intent: null }), now)).toBeNull();
});

test('an intent handed back after a red main or next starts its worker again', () => {
	const ci = readFileSync('api/ops/ci.ts', 'utf8');
	const back = ci.slice(ci.indexOf('async function handBack('));
	expect(back.slice(0, back.indexOf('\n}\n'))).toMatch(/startWorker\(ctx, /);
	expect(readFileSync('api/ops/claims.ts', 'utf8')).toMatch(/startWorker\(ctx, /);
});

test("the worker's instructions read a start and a wake, and no GitHub event or label", async () => {
	const { fireText, wakeText } = await import('../api/cloud-worker');
	const worker = readFileSync('cloud/worker.md', 'utf8');
	const start = fireText({ id: 'u', name: 'I-7', title: 'T' });
	const wake = wakeText({ id: 'u', name: 'I-7' }, 12, 'it conflicts with main');
	expect(start.startsWith('Start intent I-7 (u)')).toBe(true);
	expect(wake).toBe('Wake intent I-7 (u): PR #12 needs its worker: it conflicts with main.');
	expect(worker).toContain('"Start intent I-<n> (<uuid>)');
	expect(worker).toContain('"Wake intent I-<n> (<uuid>): PR #<number> needs its worker: <why>."');
	expect(worker).not.toMatch(/pull_request event|labeled needs-fixing|needs-fixing/i);
	// I-237: the instructions do not stop on the branch's name; live's link decides.
	expect(worker).toContain('not the branch name');
});
