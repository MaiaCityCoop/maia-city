// G (I-259) Live sweeps stalled PRs itself: nothing waits on a GitHub schedule to be woken.
// 2026-12-10: needs-fixing.yml's 15-minute schedule ran once between 05:54 and 08:36 UTC (GitHub
// drops scheduled runs), and PR #577 turned DIRTY when #575 merged; only its still-running worker
// noticed. Now live decides, from its own PR facts (pr_facts) and claims:
//   - by event: a delivery that says main moved (a push to main, main's check suite) reads every open
//     intent PR again, and one that now conflicts is labeled needs-fixing at once; a failed check
//     suite or run of a PR labels it at once;
//   - by schedule: /jobs/reconcile (Neon) sweeps every open intent PR, and fires the worker again for
//     a delegation whose draft never opened (cloud.pending's question), at most once per 20 minutes;
//   - a held claim, a PR waiting on a person (needs-person) or one labeled within the hour is left
//     alone; every label is a write through the outbox (kind label, GitHub's budget);
//   - needs() is one rule, in api/stall.ts, which the old script imports until it is retired.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { Forge } from '../api/forge';
import type { User } from '../api/identity';
import type { PrFacts } from '../src/lib/waiting';

const SECRET = 'test-stall-sweep-secret';
const admin: User = { id: 'u-stall', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
const read = (f: string) => readFileSync(f, 'utf8');
let run: (name: string, input?: object) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let app: { request: (path: string, init?: RequestInit) => Promise<Response> };
let stop = async () => {};

const HOUR = 60 * 60_000;
const clean = (more: Partial<PrFacts> = {}): PrFacts => ({
	conflict: false,
	review: false,
	queued: false,
	checks: [{ name: 'ci', state: 'passed' }],
	draft: false,
	labels: [],
	pushed_at: new Date().toISOString(),
	changes_requested: false,
	...more
});
/** What GitHub says of each PR now. */
const github = new Map<number, PrFacts>();
const labeled: number[] = [];
const fired: string[] = [];
let refuse = false;

const forge: Forge = {
	check: async () => {},
	pulls: async (numbers) =>
		Object.fromEntries(numbers.filter((n) => github.has(n)).map((n) => [n, github.get(n)!])),
	pipelineFacts: async () => ({ branches: [], prs: [], runs: [] }),
	heal: async () => {},
	label: async (pr, name) => {
		if (refuse) throw new Error(`github /repos/o/r/issues/${pr}/labels: 403`);
		if (name === 'needs-fixing') labeled.push(pr);
	}
};

let n = 0;
const deliver = async (event: string, payload: object) => {
	const { createHmac } = await import('node:crypto');
	const body = JSON.stringify(payload);
	return app.request('/webhooks/github', {
		method: 'POST',
		headers: {
			'x-github-event': event,
			'x-github-delivery': `stall-${++n}`,
			'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`
		},
		body
	});
};

/** An open intent linked to this PR; held: a session holds its claim. */
async function intentWithPr(pr: number, held = false) {
	const { id } = await run('intent.create', { title: `Has PR ${pr}` });
	await run('intent.update', { intent: id, pr_number: pr });
	if (held) await run('intent.claim', { intent: id });
	return id as string;
}

beforeAll(async () => {
	process.env.MAIA_GITHUB_WEBHOOK_SECRET = SECRET;
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-stall-sweep-${process.pid}`
	});
	stop = local.stop;
	sql = (q, p = []) => local.adapters.db.query(q, p);
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, admin);
	app = (await import('../api/index')).app as never;
	(await import('../api/forge')).setForge(forge);
	(await import('../api/cloud-worker')).setFire(async (text) => void fired.push(text));
});
afterAll(async () => {
	(await import('../api/forge')).setForge(null);
	(await import('../api/cloud-worker')).setFire(null);
	await stop();
});
beforeEach(() => {
	labeled.length = 0;
	fired.length = 0;
	refuse = false;
});

test('a push to main that makes a PR conflict wakes its worker at once, without a schedule', async () => {
	await intentWithPr(901);
	await intentWithPr(902, true);
	github.set(901, clean());
	github.set(902, clean());
	await deliver('pull_request', {
		action: 'opened',
		pull_request: { number: 901, head: { sha: 'h901', ref: 'feat/a' } }
	});
	expect(labeled).toEqual([]);
	// #575 merges: both PRs now conflict with main. Only the one nobody holds is labeled.
	github.set(901, clean({ conflict: true }));
	github.set(902, clean({ conflict: true }));
	await deliver('push', { ref: 'refs/heads/main', after: 'm2' });
	expect(labeled).toEqual([901]);
	labeled.length = 0;
	// main's own check suite says main moved too; labeled within the hour, #901 is left alone.
	await deliver('check_suite', {
		action: 'completed',
		check_suite: { head_sha: 'm2', head_branch: 'main', conclusion: 'success', pull_requests: [] }
	});
	expect(labeled).toEqual([]);
	const [w] = await sql(
		`SELECT kind, adapter, sent_at IS NOT NULL AS sent FROM forge_outbox WHERE key = 'label:901:needs-fixing'`
	);
	expect(w).toEqual({ kind: 'label', adapter: 'github', sent: true });
});

test("a PR's failed check suite labels it at once; a person's PR and an unlinked one are left alone", async () => {
	await intentWithPr(911);
	await intentWithPr(912);
	github.set(911, clean({ checks: [{ name: 'gates / gates', state: 'failed' }] }));
	github.set(912, clean({ checks: [{ name: 'ci', state: 'failed' }], labels: ['needs-person'] }));
	github.set(913, clean({ checks: [{ name: 'ci', state: 'failed' }] }));
	for (const pr of [911, 912, 913])
		await deliver('check_suite', {
			action: 'completed',
			check_suite: {
				head_sha: `h${pr}`,
				head_branch: `feat/${pr}`,
				conclusion: 'failure',
				pull_requests: [{ number: pr, head: { ref: `feat/${pr}` } }]
			}
		});
	expect(labeled).toEqual([911]);
});

test("a judge red only on the intent's open todos is the worker's own work in progress", async () => {
	await intentWithPr(921);
	github.set(
		921,
		clean({
			checks: [{ name: 'maia judge', state: 'failed', title: '0 failed, 0 not reported, 2 open' }]
		})
	);
	await deliver('check_run', {
		action: 'completed',
		check_run: { head_sha: 'h921', pull_requests: [{ number: 921, head: { ref: 'feat/921' } }] }
	});
	expect(labeled).toEqual([]);
});

test("Neon's schedule sweeps what no event woke: a quiet draft, and a delegation whose draft never opened", async () => {
	await intentWithPr(931);
	github.set(931, clean({ draft: true, pushed_at: new Date(Date.now() - 2 * HOUR).toISOString() }));
	const { id } = await run('intent.create', { title: 'Delegated, never opened' });
	await run('intent.delegate', { intent: id, to: 'claude' });
	expect(fired).toHaveLength(1);
	fired.length = 0;
	// The fire was sent, then the draft never opened; 30 minutes pass.
	await sql(`UPDATE intent SET delegated_at = now() - interval '30 minutes' WHERE id = $1`, [id]);
	await sql(
		`UPDATE forge_outbox SET sent_at = now() - interval '30 minutes' WHERE key = 'fire:' || $1`,
		[id]
	);
	const r = await (await app.request('/jobs/reconcile', { method: 'POST' })).json();
	expect(labeled).toContain(931);
	expect(fired).toHaveLength(1);
	expect(fired[0]).toContain(id);
	expect(r.swept.labeled.join(' ')).toContain('#931');
	// The next pass, ten minutes on: fired within 20 minutes, it is not fired again.
	await app.request('/jobs/reconcile', { method: 'POST' });
	expect(fired).toHaveLength(1);
	expect(read('neon.ts')).toContain("functionPath: '/jobs/reconcile'");
});

test('while GitHub refuses, the label waits in the outbox and a second sweep adds no write', async () => {
	await intentWithPr(941);
	github.set(941, clean({ conflict: true }));
	refuse = true;
	await app.request('/jobs/reconcile', { method: 'POST' });
	await app.request('/jobs/reconcile', { method: 'POST' });
	const rows = await sql(`SELECT sent_at FROM forge_outbox WHERE key = 'label:941:needs-fixing'`);
	expect(rows).toEqual([{ sent_at: null }]);
});

test('one needs() decides, in live; the label is a declared GitHub write', async () => {
	const { ADAPTERS } = await import('../api/actors');
	expect(ADAPTERS.github).toContain('label');
	expect(read('scripts/needs-fixing.ts')).toContain("from '../api/stall'");
	expect(read('scripts/needs-fixing.ts')).not.toMatch(/export function needs\(/);
	expect(read('api/ops/stall-sweep.ts')).toContain("from '../stall'");
});
