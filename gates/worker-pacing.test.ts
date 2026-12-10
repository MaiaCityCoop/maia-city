// G (I-362) Delegation bursts stay under GitHub's 20 workflow runs at once.
// 2026-12-10 10:45: ~25 delegated slices started within minutes, 19 intents held a claim at once and
// GitHub ran 22 workflow runs at once (the org's plan allows 20). The hourly fire budget (I-287)
// paced starts per hour, not workers at once. Now:
//   - config.cloudWorker.atOnce bounds workers at once so that each one's push (ci and gates on its
//     PR, two runs) plus main's own pipeline (ci, gates, promote, deploy: four) fits in
//     config.github.actionsAtOnce;
//   - a worker at work is an intent with a held claim (any session's: each pushes and runs CI), or
//     one whose start was sent in the last five minutes and has not claimed yet;
//   - with that many at work, an intent's start waits in the outbox, its attempts untouched, and is
//     sent once one lets go; the watcher's start (it pushes nothing) is never held.
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import type { Fire } from '../api/cloud-worker';
import type { User } from '../api/identity';
import type { OpContext } from '../api/ops/registry';

const admin: User = { id: 'u-pacing', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
let run: (name: string, input: object) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let ctx: OpContext;
let stop = async () => {};
let setFire: (f: Fire | null) => void = () => {};
let outbox: typeof import('../api/ops/forge-outbox');
let config: typeof import('../api/config').config;

const fired: string[] = [];
const fire: Fire = async (text) => {
	fired.push(text);
};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-pacing-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input) => ops.runOp(name, input, admin);
	ctx = ops.contextFor(admin);
	sql = (q, p = []) => ctx.db.query(q, p);
	({ setFire } = await import('../api/cloud-worker'));
	outbox = await import('../api/ops/forge-outbox');
	({ config } = await import('../api/config'));
});
afterEach(async () => {
	fired.length = 0;
	setFire(null);
	await sql('DELETE FROM forge_outbox');
	await sql('UPDATE claim SET holder = NULL');
});
afterAll(() => stop());

const idea = async (title: string) =>
	((await run('intent.create', { title })) as { id: string }).id;
/** n intents held by sessions whose leases still run. */
async function held(n: number) {
	for (let k = 0; k < n; k++) {
		const id = await idea(`Held ${k}`);
		await sql(
			`INSERT INTO claim (intent_id, holder, agent, expires_at)
			 VALUES ($1, $2, 'Claude', now() + interval '10 minutes')`,
			[id, `s-${id}`]
		);
	}
}
const start = (intent: string) =>
	outbox.send(ctx, { kind: 'fire', intent, text: `start ${intent}` });

test('workers at once fit GitHub: two runs each plus main pipeline under actionsAtOnce', () => {
	const { atOnce } = config.cloudWorker as { atOnce?: number };
	expect(atOnce).toBe(8);
	expect(atOnce! * 2 + 4).toBeLessThanOrEqual(config.github.actionsAtOnce);
});

test('with atOnce intents held, a start waits in the outbox, attempts untouched', async () => {
	setFire(fire);
	await held(config.cloudWorker.atOnce);
	const id = await idea('Waits for room');
	expect(await start(id)).toBe('queued');
	expect(fired).toEqual([]);
	const [row] = await sql(`SELECT attempts, sent_at FROM forge_outbox WHERE key = $1`, [
		`fire:${id}`
	]);
	expect(row.sent_at).toBeNull();
	expect(row.attempts).toBe(0);
});

test('a lapsed lease or a released claim frees room; the waiting start goes', async () => {
	setFire(fire);
	await held(config.cloudWorker.atOnce);
	const id = await idea('Goes once one lets go');
	expect(await start(id)).toBe('queued');
	await sql(
		`UPDATE claim SET expires_at = now() - interval '1 second'
		 WHERE intent_id = (SELECT intent_id FROM claim WHERE holder IS NOT NULL LIMIT 1)`
	);
	await sql(`UPDATE forge_outbox SET not_before = now()`);
	await outbox.drain(ctx);
	expect(fired).toEqual([`start ${id}`]);
});

test('a start sent in the last five minutes counts until its worker claims', async () => {
	setFire(fire);
	const ids = [];
	for (let k = 0; k <= config.cloudWorker.atOnce; k++) ids.push(await idea(`Burst ${k}`));
	const answers = [];
	for (const id of ids) answers.push(await start(id));
	expect(answers.filter((a) => a === 'sent')).toHaveLength(config.cloudWorker.atOnce);
	expect(answers.at(-1)).toBe('queued');
	// Six minutes on, a start that never claimed no longer holds a place.
	await sql(
		`UPDATE forge_outbox SET sent_at = sent_at - interval '6 minutes' WHERE sent_at IS NOT NULL`
	);
	await sql(`UPDATE forge_outbox SET not_before = now()`);
	await outbox.drain(ctx);
	expect(fired.at(-1)).toBe(`start ${ids.at(-1)}`);
});

test("the watcher's start is never held: it pushes nothing", async () => {
	setFire(fire);
	await held(config.cloudWorker.atOnce);
	expect(await start('watch')).toBe('sent');
	expect(fired).toEqual(['start watch']);
});
