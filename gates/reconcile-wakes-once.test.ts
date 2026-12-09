// G (I-246) Reconcile is woken only by the completions it heals, never by its own, and a burst of
// GitHub deliveries wakes it once. Before, every completed workflow_run dispatched reconcile-now,
// Reconcile's own included: a run that finished (or was cancelled by its concurrency group) woke
// the next one, more than 2,500 runs an hour, and every dispatch spent the App's GitHub quota.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { HEALED_WORKFLOWS } from '../api/checks';
import type { User } from '../api/identity';

let applyDelivery: typeof import('../api/ops/github-events').applyDelivery;
let ctx: import('../api/ops/registry').OpContext;
let sql: (q: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
let stop = async () => {};
const dispatched: string[] = [];
const admin: User = { id: 'u-wake', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-reconcile-wakes-${process.pid}`
	});
	stop = local.stop;
	sql = (q, p = []) => local.adapters.db.query(q, p);
	({ applyDelivery } = await import('../api/ops/github-events'));
	ctx = (await import('../api/ops')).contextFor(admin);
	(await import('../api/forge')).setForge({
		check: async () => {},
		pulls: async () => ({}),
		dispatch: async (event) => void dispatched.push(event)
	});
});
afterAll(async () => {
	(await import('../api/forge')).setForge(null);
	await stop();
});

const T0 = Date.UTC(2026, 11, 9, 23, 0, 0);
let n = 0;
const completed = (name: string, at: number) =>
	applyDelivery(
		ctx,
		`wake-${++n}`,
		'workflow_run',
		{ action: 'completed', workflow_run: { name, head_branch: 'main' } },
		at
	);

test("Reconcile's own completion never wakes it", async () => {
	dispatched.length = 0;
	for (let i = 0; i < 5; i++) await completed('Reconcile', T0 + i * 120_000);
	expect(dispatched).toEqual([]);
	// Nor does a workflow it does not heal.
	await completed('Auto-merge', T0 + 600_000);
	await completed('Needs fixing', T0 + 720_000);
	expect(dispatched).toEqual([]);
});

test('a completion of a workflow it heals wakes it', async () => {
	expect(Object.keys(HEALED_WORKFLOWS).sort()).toEqual(['CI', 'Deploy', 'Gates']);
	dispatched.length = 0;
	await completed('Gates', T0 + 3_600_000);
	expect(dispatched).toEqual(['reconcile-now']);
});

test('a burst of 50 deliveries in one window dispatches at most once', async () => {
	dispatched.length = 0;
	const start = T0 + 7_200_000;
	await Promise.all(
		Array.from({ length: 50 }, (_, i) =>
			completed(Object.keys(HEALED_WORKFLOWS)[i % 3] as string, start + i * 100)
		)
	);
	expect(dispatched.length).toBe(1);
	// The next window wakes it again: a lost wake costs at most one window.
	await completed('Deploy', start + 120_000);
	expect(dispatched.length).toBe(2);
	const rows = await sql(`SELECT id FROM github_delivery WHERE id LIKE 'reconcile-now:%'`);
	expect(rows.length).toBeGreaterThanOrEqual(3);
});
