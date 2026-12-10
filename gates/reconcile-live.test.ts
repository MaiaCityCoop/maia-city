// G (I-252) The healing pass runs inside live, on Neon's schedule, its actions through the outbox.
// 2026-12-09: reconcile.yml woke itself through live's webhook (2,500+ runs in an hour) and had to
// be switched off, so nothing healed the pipeline. Now live runs the pass itself:
//   - it reads the facts through the forge and plans with the one planner the script uses;
//   - a missing run on a settled head is started, a hung run cancelled, a dropped run re-run, an
//     environment serving the wrong commit redeployed, a green stuck promotion landed and a revert
//     that can never land dropped: each exactly one heal write through the outbox;
//   - an alarm is logged, never sent to GitHub;
//   - while GitHub refuses, the heals wait merged by action: a second pass adds no write and asks
//     GitHub nothing;
//   - Neon's schedule runs it, as /jobs/reconcile.
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { Forge } from '../api/forge';
import type { User } from '../api/identity';
import type { OpContext } from '../api/ops/registry';
import type { Action, Facts } from '../api/reconcile';

const admin: User = { id: 'u-heal', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
let ctx: OpContext;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let stop = async () => {};
let setForge: (f: Partial<Forge> | null) => void = () => {};
let live: typeof import('../api/ops/reconcile-live');

const MIN = 60_000;
const now = Date.now();
const facts = (): Pick<Facts, 'branches' | 'prs' | 'runs'> => ({
	branches: [
		{ name: 'main', sha: 'm1', at: now - 30 * MIN },
		{ name: 'next', sha: 'n1', at: now - 30 * MIN },
		{ name: 'live', sha: 'l1', at: now - 30 * MIN }
	],
	prs: [
		{
			number: 5,
			sha: 'p5',
			at: now - 30 * MIN,
			base: 'next',
			head: 'promote/next-m1',
			state: 'CLEAN',
			opened: now - 5 * MIN,
			passed: []
		},
		{
			number: 6,
			sha: 'p6',
			at: now - 30 * MIN,
			base: 'main',
			head: 'revert/I-9',
			state: 'DIRTY',
			opened: now - 30 * MIN,
			passed: []
		}
	],
	runs: [
		// main: CI ran, the gates never did.
		{
			id: 1,
			workflow: 'ci',
			sha: 'm1',
			status: 'completed',
			conclusion: 'success',
			created: now - 29 * MIN
		},
		// next: its gates hang; live: its gates were dropped.
		{
			id: 2,
			workflow: 'gates',
			sha: 'n1',
			status: 'in_progress',
			conclusion: null,
			created: now - 60 * MIN
		},
		{
			id: 3,
			workflow: 'gates',
			sha: 'l1',
			status: 'completed',
			conclusion: 'cancelled',
			created: now - 29 * MIN
		},
		// the revert's own gates really failed.
		{
			id: 4,
			workflow: 'gates',
			sha: 'p6',
			status: 'completed',
			conclusion: 'failure',
			created: now - 29 * MIN
		},
		{
			id: 5,
			workflow: 'ci',
			sha: 'p6',
			status: 'completed',
			conclusion: 'success',
			created: now - 29 * MIN
		}
	]
});

const healed: Action[] = [];
let refuse = false;
const forge: Partial<Forge> = {
	check: async () => {},
	pulls: async () => ({}),
	pipelineFacts: async () => facts(),
	heal: async (a) => {
		healed.push(a);
		if (refuse) throw new Error('github /repos/o/r/actions: 403');
	}
};

// No network in a gate: next's /health answers 503, so its served commit is unknown.
const realFetch = globalThis.fetch;

beforeAll(async () => {
	globalThis.fetch = (async (url: string | URL, init?: RequestInit) =>
		String(url).endsWith('/health')
			? new Response('', { status: 503 })
			: realFetch(url, init)) as typeof fetch;
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-reconcile-live-${process.pid}`
	});
	stop = local.stop;
	ctx = (await import('../api/ops')).contextFor(admin);
	sql = (q, p = []) => ctx.db.query(q, p);
	({ setForge } = await import('../api/forge'));
	live = await import('../api/ops/reconcile-live');
});
afterEach(async () => {
	healed.length = 0;
	refuse = false;
	setForge(null);
	await sql('DELETE FROM forge_outbox');
});
afterAll(async () => {
	globalThis.fetch = realFetch;
	await stop();
});

const has = (a: Partial<Action>) =>
	healed.some((h) => Object.entries(a).every(([k, v]) => (h as never)[k] === v));

test('each thing the pipeline misses becomes exactly one heal write', async () => {
	setForge(forge);
	const done = await live.reconcileLive(ctx);
	expect(has({ do: 'dispatch', workflow: 'gates', ref: 'main' })).toBe(true);
	expect(has({ do: 'cancel', run: 2 })).toBe(true);
	expect(has({ do: 'rerun', run: 3 })).toBe(true);
	// next's /health is unreachable here and live serves no commit: both are redeployed.
	expect(has({ do: 'dispatch', workflow: 'deploy', ref: 'next' })).toBe(true);
	expect(has({ do: 'dispatch', workflow: 'deploy', ref: 'live' })).toBe(true);
	expect(has({ do: 'land', pr: 5 })).toBe(true);
	expect(has({ do: 'drop', pr: 6 })).toBe(true);
	const keys = healed.map((h) => JSON.stringify(h));
	expect(new Set(keys).size).toBe(keys.length);
	expect(done.sent).toBe(healed.length);
	expect(healed.some((h) => (h as { do: string }).do === 'alarm')).toBe(false);
});

test('while GitHub refuses, a second pass adds no write and asks GitHub nothing', async () => {
	setForge(forge);
	refuse = true;
	await live.reconcileLive(ctx);
	const asked = healed.length;
	const [before] = await sql(`SELECT count(*)::int AS n FROM forge_outbox WHERE sent_at IS NULL`);
	await live.reconcileLive(ctx);
	const [after] = await sql(`SELECT count(*)::int AS n FROM forge_outbox WHERE sent_at IS NULL`);
	expect(after.n).toBe(before.n);
	expect(healed.length).toBe(asked);
});

test('without a forge the pass does nothing', async () => {
	expect(await live.reconcileLive(ctx)).toEqual({ planned: 0, sent: 0, alarms: 0, refreshed: 0 });
});

test("one planner: the script's reconcile is live's", async () => {
	const script = await import('../scripts/reconcile');
	const api = await import('../api/reconcile');
	expect(script.reconcile).toBe(api.reconcile);
});

test("Neon's schedule runs the pass as /jobs/reconcile", async () => {
	// I-335: neon.ts schedules the JOBS table, and the job router mounts every row of it.
	const neon = (await import('../neon')).default;
	expect(neon.triggers?.reconcile).toMatchObject({ functionPath: '/jobs/reconcile' });
	expect((await import('../api/jobs')).JOBS['/jobs/reconcile']?.op).toBe('job.reconcile');
});
