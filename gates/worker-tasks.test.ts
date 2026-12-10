// G (I-287) Live spreads worker starts over three tasks: up to 90 an hour, under the account's 100.
// 2026-12-10: the one task's 30 starts an hour was the first ceiling reached. Now:
//   - config lists three identical tasks, each with its own token's secret;
//   - a fire goes to the task with the most of its own budget left, so starts spread evenly;
//   - a task whose token is not set is never asked, and the start's trace says it was skipped;
//   - a task that refuses (429) hands the fire to the next one in the same drain;
//   - every task full (30 each, a fire from before tasks were named counting on the first) holds
//     the fire in the outbox: never more than 90 an hour together;
//   - the start's trace names the task it went to (the title stays: other gates read it).
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import type { Fire, Task } from '../api/cloud-worker';
import type { User } from '../api/identity';
import type { OpContext } from '../api/ops/registry';

const admin: User = { id: 'u-tasks', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
let run: (name: string, input: object) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let ctx: OpContext;
let stop = async () => {};
let setFire: (f: Fire | null) => void = () => {};
let outbox: typeof import('../api/ops/forge-outbox');
let tasks: readonly Task[];

const fired: { text: string; task: string }[] = [];
let refuses = new Set<string>();
const fire: Fire = async (text, task) => {
	fired.push({ text, task: task.id });
	if (refuses.has(task.id)) throw new Error('claude /fire: 429');
};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-tasks-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input) => ops.runOp(name, input, admin);
	ctx = ops.contextFor(admin);
	sql = (q, p = []) => ctx.db.query(q, p);
	({ setFire } = await import('../api/cloud-worker'));
	outbox = await import('../api/ops/forge-outbox');
	tasks = (await import('../api/config')).config.cloudWorker.tasks;
});
afterEach(async () => {
	fired.length = 0;
	refuses = new Set();
	setFire(null);
	await sql('DELETE FROM forge_outbox');
});
afterAll(() => stop());

async function idea(title: string) {
	const { id } = (await run('intent.create', { title })) as { id: string };
	return id;
}
const started = async (id: string) =>
	(await trace(id)).find((t) => t.title.startsWith('Cloud worker started for'));
const trace = async (id: string) =>
	((await run('intent.get', { intent: id })) as { trace: { title: string; description: string }[] })
		.trace;
const start = (intent: string) =>
	outbox.send(ctx, { kind: 'fire', intent, text: `start ${intent}` });
const sentAt = (task: string | null, n: number) =>
	sql(
		`INSERT INTO forge_outbox (key, kind, adapter, body, sent_at, task)
		 SELECT 'fire:old' || coalesce($1, '-') || g, 'fire', 'claudeTasks', '{}'::jsonb, now() - interval '30 minutes', $1
		 FROM generate_series(1, $2) g`,
		[task, n]
	);

test('three tasks, each with its own token, under the account: 30 each, 90 together', async () => {
	const { config } = await import('../api/config');
	const { SECRETS } = await import('../api/services/registry');
	const cw = config.cloudWorker;
	expect(cw.tasks.map((t) => t.id)).toEqual([
		'trig_01CDpCSTw3HzbKjYNHE81kqi',
		'trig_015gg5CxjJ1bETdQSabGSHnx',
		'trig_01FJT3NQJdgoWa7wzLbD7tTj'
	]);
	expect(cw.tasks.map((t) => SECRETS[t.credential].env)).toEqual([
		'MAIA_CLOUD_WORKER_FIRE_TOKEN',
		'MAIA_CLOUD_WORKER_FIRE_TOKEN_2',
		'MAIA_CLOUD_WORKER_FIRE_TOKEN_3'
	]);
	expect(cw.taskPerHour).toBe(30);
	expect(cw.firesPerHour).toBe(90);
	expect(cw.firesPerHour).toBeLessThan(cw.accountPerHour);
});

test('a fire goes to the task with the most budget left, so starts spread', async () => {
	setFire(fire);
	await sentAt(tasks[0].id, 5);
	await sentAt(tasks[1].id, 2);
	for (let k = 0; k < 6; k++) await start(`s${k}`);
	// 5, 2 and 0 used: the third takes fires until it ties the second, then they take turns; the
	// first, the fullest, waits until the others catch up.
	const [a, b, c] = tasks.map((t) => t.id);
	expect(fired.map((f) => f.task)).toEqual([c, c, b, c, b, c]);
});

test('the trace of a start names the task; a refusing task hands the fire to the next', async () => {
	setFire(fire);
	refuses = new Set([tasks[0].id]);
	const id = await idea('Started on the second task');
	expect(await start(id)).toBe('sent');
	expect(fired.map((f) => f.task)).toEqual([tasks[0].id, tasks[1].id]);
	expect((await started(id))?.description).toContain(`Task ${tasks[1].id} took it.`);
	// Within one drain the refusing task is passed over, not asked again for each fire.
	fired.length = 0;
	await outbox.sendAll(ctx, [
		{ kind: 'fire', intent: 'one', text: 'start one' },
		{ kind: 'fire', intent: 'two', text: 'start two' }
	]);
	expect(fired.map((f) => f.task)).toEqual([tasks[0].id, tasks[2].id, tasks[1].id]);
});

test('every task full holds the fire: never more than 90 an hour, old unnamed fires on the first', async () => {
	setFire(fire);
	await sentAt(null, 30);
	await sentAt(tasks[1].id, 30);
	expect(await start('third')).toBe('sent');
	expect(fired.map((f) => f.task)).toEqual([tasks[2].id]);
	await sentAt(tasks[2].id, 29);
	fired.length = 0;
	await sql(`UPDATE forge_outbox SET sent_at = sent_at - interval '61 seconds'`);
	expect(await start('held')).toBe('queued');
	expect(fired).toEqual([]);
	const [n] = await sql(
		`SELECT count(*)::int AS n FROM forge_outbox WHERE sent_at > now() - interval '1 hour'`
	);
	expect(n.n).toBe(90);
});

test('a task whose token is not set is skipped, and the trace says so', async () => {
	const keep = ['', '_2', '_3'].map((s) => process.env[`MAIA_CLOUD_WORKER_FIRE_TOKEN${s}`]);
	delete process.env.MAIA_CLOUD_WORKER_FIRE_TOKEN;
	delete process.env.MAIA_CLOUD_WORKER_FIRE_TOKEN_3;
	process.env.MAIA_CLOUD_WORKER_FIRE_TOKEN_2 = 'sk-test-two';
	const real = globalThis.fetch;
	const urls: string[] = [];
	globalThis.fetch = (async (url: string | URL) => {
		urls.push(String(url));
		return new Response('{}', { status: 200 });
	}) as typeof fetch;
	try {
		const { fireTasks } = await import('../api/cloud-worker');
		expect(fireTasks().map((t) => t.id)).toEqual([tasks[1].id]);
		const id = await idea('Only the second task');
		expect(await start(id)).toBe('sent');
		expect(urls).toHaveLength(1);
		expect(urls[0]).toContain(`/${tasks[1].id}/fire`);
		const t = await started(id);
		expect(t?.description).toContain(`Task ${tasks[1].id} took it.`);
		expect(t?.description).toContain(`Skipped ${tasks[0].id}, ${tasks[2].id}`);
	} finally {
		globalThis.fetch = real;
		['', '_2', '_3'].forEach((s, k) => {
			const name = `MAIA_CLOUD_WORKER_FIRE_TOKEN${s}`;
			if (keep[k] === undefined) delete process.env[name];
			else process.env[name] = keep[k];
		});
	}
});
