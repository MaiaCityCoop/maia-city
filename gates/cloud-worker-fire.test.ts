// G (I-250) Live starts the cloud worker itself: the task's run API, not a GitHub dispatch.
// 2026-12-10: starting a worker took a repository_dispatch, a workflow run, an empty branch and an
// empty draft PR, all only to fire a scheduled task, and all lost when GitHub refused writes. Now:
//   - with the task's token, a delegation fires the task once from live, with a text naming the
//     intent and its branch, and nothing is dispatched to GitHub;
//   - without it, nothing is fired and nothing is dispatched: live starts no worker (I-285);
//   - fires go through the outbox under their own budget: 30 an hour per task (I-286), 90 over the
//     three tasks together (I-287), and a 429 from every task holds fires only, never GitHub's
//     writes: a refused fire waits in the outbox;
//   - the fire is one POST to the task's run API with its token, never retried by the transport.
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import type { Fire } from '../api/cloud-worker';
import type { Check, Forge } from '../api/forge';
import type { User } from '../api/identity';
import type { OpContext } from '../api/ops/registry';

const admin: User = { id: 'u-fire2', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
let run: (name: string, input: object) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let ctx: OpContext;
let stop = async () => {};
let setForge: (f: Partial<Forge> | null) => void = () => {};
let setFire: (f: Fire | null) => void = () => {};
let outbox: typeof import('../api/ops/forge-outbox');
let cfg: typeof import('../api/config').config;
const worker = () => cfg.cloudWorker;

const fired: string[] = [];
const dispatched: string[] = [];
const posted: Check[] = [];
let taskSays = 200;
const fire: Fire = async (text) => {
	fired.push(text);
	if (taskSays !== 200) throw new Error(`claude /fire: ${taskSays}`);
};
const forge: Partial<Forge> = {
	check: async (c) => void posted.push(c),
	pulls: async () => ({}),
	dispatch: async (event) => void dispatched.push(event)
};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-fire-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input) => ops.runOp(name, input, admin);
	ctx = ops.contextFor(admin);
	// One database for the whole file, even if another file's local live replaces the global one.
	sql = (q, p = []) => ctx.db.query(q, p);
	({ setForge } = await import('../api/forge'));
	({ setFire } = await import('../api/cloud-worker'));
	outbox = await import('../api/ops/forge-outbox');
	cfg = (await import('../api/config')).config;
});
afterEach(async () => {
	fired.length = 0;
	dispatched.length = 0;
	posted.length = 0;
	taskSays = 200;
	setForge(null);
	setFire(null);
	await sql('DELETE FROM forge_outbox');
});
afterAll(() => stop());

async function idea(title: string) {
	const { id } = (await run('intent.create', { title })) as { id: string };
	const { name } = (await run('intent.get', { intent: id })) as { name: string };
	return { id, name };
}
const titles = async (id: string) =>
	((await run('intent.get', { intent: id })) as { trace: { title: string }[] }).trace.map(
		(t) => t.title
	);

test('with the task token a delegation fires the task, naming the intent and its branch; nothing is dispatched', async () => {
	setForge(forge);
	setFire(fire);
	const i = await idea('Fired from live');
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(dispatched).toEqual([]);
	expect(fired).toHaveLength(1);
	expect(fired[0]).toContain(i.name);
	expect(fired[0]).toContain(i.id);
	expect(fired[0]).toContain(`avenMAIA/i-${i.name.slice(2)}`);
	expect(await titles(i.id)).toContain(`Cloud worker started for ${i.name}: live fired its task`);
});

test('without the task token nothing starts a worker: no fire, no dispatch (I-285)', async () => {
	setForge(forge);
	const i = await idea('Not dispatched');
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	expect(fired).toEqual([]);
	expect(dispatched).toEqual([]);
	expect(await titles(i.id)).toContain(`No cloud worker can start for ${i.name}`);
});

test('fires keep their own budget: 30 an hour per task, 90 over the three', async () => {
	setFire(fire);
	const { config } = await import('../api/config');
	const n = config.cloudWorker.firesPerHour + 5;
	expect(config.cloudWorker.firesPerHour).toBe(90);
	expect(config.cloudWorker.taskPerHour).toBe(30);
	for (let k = 0; k < n; k++) {
		await outbox.send(ctx, { kind: 'fire', intent: `i${k}`, text: `start i${k}` });
		// Under the minute budget (10), as if each fire came 7 s apart, all within the hour.
		await sql(
			`UPDATE forge_outbox SET sent_at = sent_at - interval '7 seconds' WHERE sent_at IS NOT NULL`
		);
	}
	expect(fired).toHaveLength(config.cloudWorker.firesPerHour);
	const [left] = await sql('SELECT count(*)::int AS n FROM forge_outbox WHERE sent_at IS NULL');
	expect(left.n).toBe(5);
	const per = await sql(
		`SELECT task, count(*)::int AS n FROM forge_outbox WHERE sent_at IS NOT NULL GROUP BY task`
	);
	expect(per.map((p: { n: number }) => p.n)).toEqual([30, 30, 30]);
});

test("a 429 from every task holds fires, never GitHub's writes", async () => {
	setForge(forge);
	setFire(fire);
	taskSays = 429;
	expect(await outbox.send(ctx, { kind: 'fire', intent: 'x', text: 'start x' })).toBe('queued');
	expect(await outbox.send(ctx, { kind: 'fire', intent: 'y', text: 'start y' })).toBe('queued');
	// The first fire asked each task once; the second waits without asking.
	expect(fired).toHaveLength(worker().tasks.length);
	const check = {
		sha: 'c'.repeat(40),
		name: 'maia judge',
		conclusion: 'success' as const,
		title: 't',
		summary: ''
	};
	expect(await outbox.send(ctx, { kind: 'check', check })).toBe('sent');
	expect(posted).toHaveLength(1);
});

test("the fire is one POST to the task's run API with its token, never retried", async () => {
	const { getFire } = await import('../api/cloud-worker');
	const task = worker().tasks[0];
	const { config } = await import('../api/config');
	const calls: { url: string; init: RequestInit }[] = [];
	const real = globalThis.fetch;
	const before = process.env.MAIA_CLOUD_WORKER_FIRE_TOKEN;
	process.env.MAIA_CLOUD_WORKER_FIRE_TOKEN = 'sk-test-task';
	let status = 200;
	globalThis.fetch = (async (url: string | URL, init: RequestInit) => {
		calls.push({ url: String(url), init });
		return new Response('{}', { status });
	}) as typeof fetch;
	try {
		const live = getFire();
		expect(live).not.toBeNull();
		await live!('start I-1', task);
		expect(calls[0].url).toBe(`${config.cloudWorker.fireUrl}/${task.id}/fire`);
		const headers = new Headers(calls[0].init.headers);
		expect(headers.get('authorization')).toBe('Bearer sk-test-task');
		expect(headers.get('anthropic-beta')).toContain('experimental-cc-routine');
		expect(JSON.parse(String(calls[0].init.body))).toEqual({ text: 'start I-1' });
		status = 503;
		await expect(live!('again', task)).rejects.toThrow('claude /fire: 503');
		expect(calls).toHaveLength(2);
	} finally {
		globalThis.fetch = real;
		if (before === undefined) delete process.env.MAIA_CLOUD_WORKER_FIRE_TOKEN;
		else process.env.MAIA_CLOUD_WORKER_FIRE_TOKEN = before;
	}
});
