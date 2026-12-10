// G (I-271) A pipeline watcher: live notices stalls, ceilings and drift, and an agent acts on them.
// 2026-12-10: the Reconcile workflow woke itself 2,500+ times an hour and spent the App's write limit,
// needs-fixing.yml's schedule ran once in three hours, and 76 claims expired while held in a week;
// each was found only by a person's audit. Now live measures the pipeline itself:
//   - every signal is computed from live's own records by one pure function (api/watch.ts), and its
//     threshold is code beside it;
//   - Neon's schedule runs the watch (/jobs/watch, every 10 minutes): a crossed threshold writes a
//     trace record on the intents concerned (or a pipeline record) and fires the watcher, a cloud
//     worker run with the signals and their evidence as data, at most once per signal and window;
//   - pipeline.health answers each signal, its threshold and its last value, and the Dashboard shows it;
//   - cloud/worker.md says what a watcher run may do: never loosen a gate, merge or sign.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { User } from '../api/identity';
import { signalsOf, THRESHOLDS, WINDOW_MS, watcherText, type WatchFacts } from '../api/watch';

const admin: User = { id: 'u-watch', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
const read = (f: string) => readFileSync(f, 'utf8');
const HOUR = 3_600_000;
let run: (name: string, input?: object) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let watch: (now?: number) => Promise<{ crossed: string[]; fired: string[] }>;
let app: { request: (path: string, init?: RequestInit) => Promise<Response> };
let stop = async () => {};
const fired: string[] = [];

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-pipeline-watch-${process.pid}`
	});
	stop = local.stop;
	sql = (q, p = []) => local.adapters.db.query(q, p);
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, admin);
	const w = await import('../api/ops/watch');
	watch = (now) => w.watch(ops.contextFor(admin), now);
	app = (await import('../api/index')).app as never;
	(await import('../api/cloud-worker')).setFire(async (text) => void fired.push(text));
});
afterAll(async () => {
	(await import('../api/cloud-worker')).setFire(null);
	await stop();
});
beforeEach(() => {
	fired.length = 0;
});

const quiet: WatchFacts = {
	now: Date.parse('2026-12-10T12:00:00Z'),
	prs: [],
	lost_claims: [],
	outbox: [],
	ceilings: [],
	revert_rate: null,
	gate_failure_rate: null,
	main_gate_failure_rate: null
};

test('each signal is computed from facts by one function, against its threshold in code', () => {
	const now = quiet.now;
	const healthy = signalsOf(quiet);
	expect(healthy.filter((s) => s.crossed)).toEqual([]);
	expect(healthy.map((s) => s.name)).toEqual(
		expect.arrayContaining([
			'claims_expired',
			'pr_unworked',
			'conflict_untaken',
			'red_unfixed',
			'outbox_waiting:github',
			'outbox_waiting:claudeTasks',
			'revert_rate',
			'gate_failure_rate',
			'main_gate_failure_rate'
		])
	);
	for (const s of healthy) expect(typeof s.threshold).toBe('number');

	const off = signalsOf({
		now,
		prs: [
			{
				intent: 'i-1',
				name: 'I-1',
				pr: 901,
				why: 'it conflicts with main',
				pushed_at: now - 3 * HOUR
			},
			{ intent: 'i-2', name: 'I-2', pr: 902, why: 'ci failure', pushed_at: now - 3 * HOUR },
			{
				intent: 'i-3',
				name: 'I-3',
				pr: 903,
				why: 'its worker went quiet',
				pushed_at: now - 5 * HOUR
			},
			// Fresh: its worker was just woken, so it is not stalled yet.
			{ intent: 'i-4', name: 'I-4', pr: 904, why: 'ci failure', pushed_at: now - 10 * 60_000 },
			{ intent: 'i-5', name: 'I-5', pr: 905, why: null, pushed_at: now - 9 * HOUR }
		],
		lost_claims: Array.from({ length: THRESHOLDS.claims_expired + 1 }, (_, k) => ({
			intent: `c-${k}`,
			name: `I-${100 + k}`
		})),
		outbox: [
			{ adapter: 'github', created_at: now - 45 * 60_000 },
			{ adapter: 'claudeTasks', created_at: now - 60_000 }
		],
		ceilings: [
			{ name: 'github_writes_per_hour', used: 390, limit: 400, use: 0.975 },
			{ name: 'actions_at_once', used: 3, limit: 20, use: 0.15 },
			{ name: 'neon_schedule_missed', used: null, limit: 0, use: null }
		],
		revert_rate: 0.2,
		gate_failure_rate: 0.01,
		// Speed never trades against safety: a red main is watched like a ceiling.
		main_gate_failure_rate: 0.002
	});
	const by = Object.fromEntries(off.map((s) => [s.name, s]));
	expect(by.conflict_untaken).toMatchObject({ value: 1, crossed: true, about: ['i-1'] });
	expect(by.red_unfixed).toMatchObject({ value: 1, crossed: true, about: ['i-2'] });
	expect(by.pr_unworked).toMatchObject({ value: 1, crossed: true, about: ['i-3'] });
	expect(by.claims_expired.crossed).toBe(true);
	expect(by.claims_expired.about).toHaveLength(THRESHOLDS.claims_expired + 1);
	expect(by.claims_expired.evidence).toContain('I-100');
	expect(by['outbox_waiting:github']).toMatchObject({ value: 45, crossed: true });
	expect(by['outbox_waiting:claudeTasks']).toMatchObject({ value: 1, crossed: false });
	expect(by['ceiling:github_writes_per_hour'].crossed).toBe(true);
	expect(by['ceiling:actions_at_once'].crossed).toBe(false);
	// Unknown is not healthy and not crossed: it says unknown.
	expect(by['ceiling:neon_schedule_missed']).toMatchObject({ value: null, crossed: false });
	expect(by.revert_rate.crossed).toBe(true);
	expect(by.gate_failure_rate.crossed).toBe(false);
	expect(by.main_gate_failure_rate.crossed).toBe(true);
	expect(by.conflict_untaken.evidence).toContain('#901');

	const text = watcherText(off.filter((s) => s.crossed));
	expect(text.startsWith('Watch the pipeline:')).toBe(true);
	expect(text).toContain('conflict_untaken');
	expect(text).toContain('#901');
});

test('a crossed threshold traces on the intent concerned and fires the watcher once per window', async () => {
	const { id } = await run('intent.create', { title: 'Has a stalled PR' });
	await run('intent.update', { intent: id, pr_number: 931 });
	const pushed = new Date(Date.now() - 4 * HOUR).toISOString();
	await sql(`INSERT INTO pr_facts (pr_number, head_sha, facts) VALUES ($1, 'h931', $2::jsonb)`, [
		931,
		JSON.stringify({
			conflict: true,
			review: false,
			queued: false,
			checks: [{ name: 'ci', state: 'passed' }],
			draft: false,
			labels: [],
			pushed_at: pushed,
			changes_requested: false
		})
	]);

	const now = Date.now();
	const first = await watch(now);
	expect(first.crossed).toContain('conflict_untaken');
	expect(first.fired).toContain('conflict_untaken');
	expect(fired).toHaveLength(1);
	expect(fired[0]).toStartWith('Watch the pipeline:');
	expect(fired[0]).toContain('#931');
	const traced = await sql(
		`SELECT t.title, t.subject FROM trace t JOIN ref r ON r.from_id = t.id AND r.rel = 'about'
		 WHERE r.to_id = $1 AND t.subject = 'watch:conflict_untaken'`,
		[id]
	);
	expect(traced).toHaveLength(1);

	// Still crossed an hour later: no second fire, no second record.
	const again = await watch(now + HOUR);
	expect(again.crossed).toContain('conflict_untaken');
	expect(again.fired).toEqual([]);
	expect(fired).toHaveLength(1);

	// After the window it fires once more.
	const later = await watch(now + WINDOW_MS + HOUR);
	expect(later.fired).toContain('conflict_untaken');
	expect(fired).toHaveLength(2);
});

test('pipeline.health answers each signal, its threshold and its last value', async () => {
	const h = await run('pipeline.health');
	expect(h.window_hours).toBe(WINDOW_MS / HOUR);
	const c = h.signals.find((s: { name: string }) => s.name === 'conflict_untaken');
	expect(c).toMatchObject({ threshold: THRESHOLDS.conflict_untaken, value: 1, crossed: true });
	expect(typeof c.measured_at).toBe('string');
	expect(h.signals.find((s: { name: string }) => s.name === 'revert_rate')).toBeTruthy();
});

test("Neon's schedule runs the watch every 10 minutes", async () => {
	const neon = (await import('../neon')).default;
	expect(Object.values(neon.triggers ?? {})).toContainEqual(
		expect.objectContaining({ type: 'schedule', functionPath: '/jobs/watch' })
	);
	const res = await app.request('/jobs/watch', { method: 'POST' });
	expect(res.status).toBe(200);
	expect(await res.json()).toMatchObject({ crossed: expect.any(Array), fired: expect.any(Array) });
});

test("the watcher's limits are in cloud/worker.md and the Dashboard shows the health card", () => {
	const worker = read('cloud/worker.md');
	expect(worker).toContain('Watch the pipeline');
	expect(worker).toContain('pipeline.health');
	expect(worker).toMatch(/never loosen a gate/i);
	expect(read('src/lib/Dashboard.svelte')).toContain("'pipeline.health'");
});
