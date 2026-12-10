// G (I-254) Merging and healing run only in live. 2026-12-10: once I-251 (live switches auto-merge
// on) and I-252 (the healing pass as a Neon job, since I-266 the pipeline actor) were live, auto-merge.yml still
// minted the App's token after every CI run to do what live already did, and live's webhook still
// dispatched reconcile-now to a Reconcile workflow that had been disabled since 2026-12-09. Now:
//   - neither workflow exists, and no workflow listens for reconcile-now;
//   - no GitHub delivery, of any kind, makes live dispatch anything: a promotion's event refreshes
//     its PR facts and the 10-minute pass in live does the rest.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { User } from '../api/identity';

let applyDelivery: typeof import('../api/ops/github-events').applyDelivery;
let ctx: import('../api/ops/registry').OpContext;
let sql: (q: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
let stop = async () => {};
const dispatched: string[] = [];
const admin: User = {
	id: 'u-retired',
	name: 'Ada',
	role: 'admin',
	liveRole: 'admin',
	agent: false
};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-workflows-retired-${process.pid}`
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

const WF = '.github/workflows';

test('auto-merge.yml and reconcile.yml are gone, and nothing listens for reconcile-now', () => {
	expect(existsSync(`${WF}/auto-merge.yml`)).toBe(false);
	expect(existsSync(`${WF}/reconcile.yml`)).toBe(false);
	for (const f of readdirSync(WF))
		expect(readFileSync(`${WF}/${f}`, 'utf8')).not.toContain('reconcile-now');
});

test('no GitHub delivery makes live dispatch a workflow', async () => {
	dispatched.length = 0;
	let n = 0;
	const deliver = (event: string, p: Record<string, unknown>) =>
		applyDelivery(ctx, `retired-${++n}`, event, p as never);
	for (const name of ['CI', 'Gates', 'Deploy', 'Reconcile'])
		await deliver('workflow_run', {
			action: 'completed',
			workflow_run: { name, head_branch: 'next' }
		});
	await deliver('check_run', {
		action: 'completed',
		check_run: {
			head_sha: 'c1',
			pull_requests: [{ number: 903, head: { ref: 'promote/live-c1' } }]
		}
	});
	await deliver('pull_request', {
		action: 'synchronize',
		pull_request: {
			number: 904,
			head: { sha: 'd1', ref: 'promote/next-d1' },
			base: { ref: 'next' }
		}
	});
	expect(dispatched).toEqual([]);
	expect(await sql(`SELECT id FROM inbound_delivery WHERE id LIKE 'reconcile-now:%'`)).toEqual([]);
});

test("live's own pass is what heals: the engine's schedule ticks the pipeline actor (I-266)", async () => {
	// I-335: neon.ts schedules the JOBS table; the actor engine's pass is its every-minute row.
	expect((await import('../neon')).default.triggers?.actors?.functionPath).toBe('/jobs/actors');
	const { ticking } = await import('../api/actors');
	await import('../api/ops/actors');
	expect(ticking()).toContainEqual({ kind: 'pipeline', every_s: 600, deploy: false });
});
