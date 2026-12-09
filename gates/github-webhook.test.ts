// G (I-220) GitHub tells us; we do not ask. Before, every open board asked GitHub for every open
// PR every 30 s (intent.pr_status): seconds late at best, and most of the shared API budget.
// Now the avenMAIA App's webhook, signed (X-Hub-Signature-256) and applied once per delivery,
// stores each touched PR's facts in pr_facts; the board follows those rows as a live query, so a
// check turning green shows in seconds; an event that can move a promotion wakes the reconcile
// pass at once; the reconcile pass refreshes every open PR each run, in case a delivery is lost.
// The secret is its own random value, on live only: never derived from or shared with the App key.
// GitHub refuses a repository secret whose name starts with GITHUB_ (HTTP 422), so none of ours does.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { PrFacts } from '../src/lib/waiting';
import type { User } from '../api/identity';
import { SECRETS } from '../api/services/registry';

const SECRET = 'test-github-webhook-secret';
const read = (f: string) => readFileSync(f, 'utf8');
let run: (name: string, input?: object) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
let app: { request: (path: string, init?: RequestInit) => Promise<Response> };
let stop = async () => {};
const asked: number[][] = [];
const dispatched: string[] = [];
const admin: User = { id: 'u-hook', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
const facts = (state: 'running' | 'passed'): PrFacts => ({
	conflict: false,
	review: false,
	queued: false,
	checks: [{ name: 'ci', state }]
});
let reported: PrFacts = facts('running');

beforeAll(async () => {
	process.env.MAIA_GITHUB_WEBHOOK_SECRET = SECRET;
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-github-webhook-${process.pid}`
	});
	stop = local.stop;
	sql = (q, p = []) => local.adapters.db.query(q, p);
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, admin);
	app = (await import('../api/index')).app as never;
	(await import('../api/forge')).setForge({
		check: async () => {},
		pulls: async (numbers) => {
			asked.push(numbers);
			return Object.fromEntries(numbers.map((n) => [n, reported]));
		},
		dispatch: async (event) => void dispatched.push(event)
	});
});
afterAll(async () => {
	(await import('../api/forge')).setForge(null);
	await stop();
});

let n = 0;
const deliver = (event: string, payload: object, signature?: string) => {
	const body = JSON.stringify(payload);
	return app.request('/webhooks/github', {
		method: 'POST',
		headers: {
			'x-github-event': event,
			'x-github-delivery': `d-${++n}`,
			'x-hub-signature-256':
				signature ?? `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`
		},
		body
	});
};
const row = async (pr: number) =>
	(await sql('SELECT facts, head_sha FROM pr_facts WHERE pr_number = $1', [pr]))[0];

test('only a delivery signed with the secret is read', async () => {
	const { verifyGithub } = await import('../api/ops/github-events');
	const sig = `sha256=${createHmac('sha256', SECRET).update('{}').digest('hex')}`;
	expect(verifyGithub(SECRET, '{}', sig)).toBe(true);
	expect(verifyGithub(SECRET, '{} ', sig)).toBe(false);
	expect(verifyGithub(undefined, '{}', sig)).toBe(false);
	expect(verifyGithub(SECRET, '{}', sig.replace('sha256=', 'sha1='))).toBe(false);
	expect((await deliver('ping', {}, 'sha256=00')).status).toBe(401);
	expect((await deliver('ping', {})).status).toBe(200);
});

test("a PR's change is stored once, read once, and pushed to the board's live rows", async () => {
	const { id } = await run('intent.create', { title: 'Has a PR' });
	await run('intent.update', { intent: id, pr_number: 801 });
	const opened = {
		action: 'opened',
		pull_request: { number: 801, head: { sha: 'a1', ref: 'feat/x' } }
	};
	expect((await (await deliver('pull_request', opened)).json()).refreshed).toBe(1);
	expect(await row(801)).toMatchObject({ head_sha: 'a1', facts: facts('running') });
	// A check run names its PRs; the facts move on, and the op the agents read follows.
	reported = facts('passed');
	const check = {
		action: 'completed',
		check_run: { head_sha: 'a1', pull_requests: [{ number: 801, head: { ref: 'feat/x' } }] }
	};
	await deliver('check_run', check);
	expect((await run('intent.pr_status'))[id]).toEqual(facts('passed'));
	// A commit status names only its commit: the PR whose head it is.
	asked.length = 0;
	await deliver('status', { sha: 'a1', state: 'success' });
	expect(asked).toEqual([[801]]);
	// GitHub retries with the same delivery id: applied once.
	const body = JSON.stringify(check);
	const again = () =>
		app.request('/webhooks/github', {
			method: 'POST',
			headers: {
				'x-github-event': 'check_run',
				'x-github-delivery': 'same-id',
				'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`
			},
			body
		});
	await again();
	expect(await (await again()).json()).toEqual({ duplicate: true });
	// A closed PR leaves the board's rows.
	await deliver('pull_request', { ...opened, action: 'closed' });
	expect(await row(801)).toBeUndefined();
});

test('an event that can move a promotion wakes the reconcile pass at once; others do not', async () => {
	dispatched.length = 0;
	await deliver('check_run', {
		action: 'completed',
		check_run: { head_sha: 'b1', pull_requests: [{ number: 802, head: { ref: 'feat/y' } }] }
	});
	expect(dispatched).toEqual([]);
	await deliver('check_run', {
		action: 'completed',
		check_run: {
			head_sha: 'c1',
			pull_requests: [{ number: 803, head: { ref: 'promote/live-c1' } }]
		}
	});
	// I-246: one wake per window; clear it so the next completion wakes again.
	await sql(`DELETE FROM github_delivery WHERE id LIKE 'reconcile-now:%'`);
	const run = (action: string, name: string) =>
		deliver('workflow_run', { action, workflow_run: { name, head_branch: 'next' } });
	await run('completed', 'Gates');
	await run('requested', 'Gates');
	await run('completed', 'Reconcile');
	expect(dispatched).toEqual(['reconcile-now', 'reconcile-now']);
	const wf = read('.github/workflows/reconcile.yml');
	expect(wf).toMatch(/repository_dispatch:\s*\n\s*types: \[reconcile-now\]/);
	expect(wf).toMatch(/schedule:/);
});

test("the fallback refresh keeps only open intents' PRs and reads them in one call", async () => {
	const { id } = await run('intent.create', { title: 'Still open' });
	await run('intent.update', { intent: id, pr_number: 804 });
	await sql(`INSERT INTO pr_facts (pr_number, facts) VALUES (999, '{}')`);
	asked.length = 0;
	const r = await (await app.request('/jobs/pr-facts', { method: 'POST' })).json();
	expect(r.refreshed).toBeGreaterThanOrEqual(1);
	expect(asked).toHaveLength(1);
	expect(await row(999)).toBeUndefined();
	expect(await row(804)).toBeTruthy();
	expect(read('scripts/reconcile.ts')).toContain('/jobs/pr-facts');
});

test('the board follows the rows live and no longer polls GitHub', async () => {
	const boot = await run('app.boot');
	expect(Object.keys(boot.live)).toContain('intent.live_prs');
	expect(read('src/lib/IntentBoard.svelte')).not.toContain("'intent.pr_status'");
	expect(read('src/lib/intents.svelte.ts')).toContain("firstFromBoot('intent.live_prs')");
	expect(read('api/ops/prs.ts')).not.toMatch(/getForge|pulls\(/);
	// The secret reaches live only.
	expect(read('.github/workflows/deploy.yml')).toContain(
		"MAIA_GITHUB_WEBHOOK_SECRET: ${{ github.ref_name == 'live' && secrets.MAIA_GITHUB_WEBHOOK_SECRET || '' }}"
	);
});

test('no secret is named so GitHub refuses to store it', () => {
	const refused = Object.values(SECRETS)
		.map((s) => s.env)
		.filter((env) => env.startsWith('GITHUB_'));
	expect(refused).toEqual([]);
	const workflows = read('.github/workflows/deploy.yml').match(/secrets\.(\w+)/g) ?? [];
	expect(
		workflows.filter((s) => s.startsWith('secrets.GITHUB_') && s !== 'secrets.GITHUB_TOKEN')
	).toEqual([]);
});
