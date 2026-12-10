// I-287: live's worker starts spread over the cloud worker's tasks. Each task keeps its own hourly
// budget, counted from the outbox's sent fires; a fire goes to the task with the most left, a task
// that refuses it (429) hands it to the next for the rest of the drain, and the start's trace names
// the task and the tasks this live has no token for. The outbox (forge-outbox.ts) calls these.
import { fireTasks, getFire, type Task } from '../cloud-worker';
import { config } from '../config';
import { log } from '../log';
import type { Write } from './forge-outbox';
import { appendTrace } from './intents';
import type { OpContext } from './registry';

type FireWrite = Extract<Write, { kind: 'fire' }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The service said slow down: the rest of this drain waits too. */
export const throttled = (e: Error) => /: (403|429)\b/.test(e.message);

/**
 * I-287: each reachable worker task's own starts left this hour. A fire sent before tasks were
 * named counts against the first task, the only one there was.
 */
export async function taskRoom(ctx: OpContext): Promise<Map<string, number>> {
	const { tasks, taskPerHour } = config.cloudWorker;
	const used = await ctx.db.query<{ task: string; n: number }>(
		`SELECT coalesce(task, $1) AS task, count(*)::int AS n FROM forge_outbox
		 WHERE adapter = 'claudeTasks' AND sent_at > now() - interval '1 hour' GROUP BY 1`,
		[tasks[0].id]
	);
	const by = new Map(used.map((u) => [u.task, u.n]));
	return new Map(fireTasks().map((t) => [t.id, Math.max(0, taskPerHour - (by.get(t.id) ?? 0))]));
}

/** I-287: the starts every reachable task has left this hour, together. */
export async function allTasksRoom(ctx: OpContext) {
	return [...(await taskRoom(ctx)).values()].reduce((a, b) => a + b, 0);
}

/**
 * I-362: workers at work, each one's push a few GitHub workflow runs: intents with a held lease
 * (any session's: each pushes and runs CI) and intents whose start went out in the last five
 * minutes and has not claimed yet.
 */
export async function workersAtWork(ctx: OpContext): Promise<number> {
	const [n] = await ctx.db.query<{ n: number }>(
		`SELECT count(*)::int AS n FROM (
		   SELECT intent_id::text AS id FROM claim WHERE holder IS NOT NULL AND expires_at > now()
		   UNION
		   SELECT body->>'intent' FROM forge_outbox
		   WHERE adapter = 'claudeTasks' AND sent_at > now() - interval '5 minutes'
		     AND body->>'intent' ~* $1) w`,
		[UUID.source]
	);
	return n!.n;
}

/** I-287, I-362: what a drain may still start: each task's room this hour, and workers at once. */
export type Room = { tasks: Map<string, number>; workers: number } | null;
export const fireRoom = async (ctx: OpContext): Promise<Room> => ({
	tasks: await taskRoom(ctx),
	workers: config.cloudWorker.atOnce - (await workersAtWork(ctx))
});

/**
 * I-287: fires a start at the task with the most budget left; a task that says slow down is passed
 * over for the rest of the drain and the next one is asked. Says which task took it. I-362: an
 * intent's start waits while atOnce workers are at work; the watcher's (it pushes nothing) never.
 */
export async function deliverFire(w: FireWrite, room: Room) {
	const fire = getFire();
	if (!fire || !room) throw new Error('no_fire');
	const paced = UUID.test(w.intent);
	if (paced && room.workers <= 0)
		throw new Error(`waits: ${config.cloudWorker.atOnce} workers at work, GitHub's runs at once`);
	const left = room.tasks;
	const tasks = new Map(fireTasks().map((t) => [t.id, t] as [string, Task]));
	let refusal: Error | null = null;
	for (;;) {
		const [id] = [...left].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0] ?? [];
		const task = id ? tasks.get(id) : undefined;
		if (!task) throw refusal ?? new Error('waits: no worker task has room this hour');
		const failure = await fire(w.text, task).then(
			() => null,
			(e: Error) => e
		);
		if (!failure) {
			left.set(task.id, left.get(task.id)! - 1);
			if (paced) room.workers -= 1;
			return task.id;
		}
		if (!throttled(failure)) throw failure;
		log('warn', 'forge.task_refused', { task: task.id, error: failure });
		left.set(task.id, 0);
		refusal = failure;
	}
}

/** I-287: each start's trace names the task it went to, and the tasks this live cannot reach. */
export async function traceStarts(ctx: OpContext, sent: { body: Write; task?: string }[]) {
	const fires = sent.filter((r) => r.body.kind === 'fire' && r.task && UUID.test(r.body.intent));
	if (!fires.length) return;
	const reached = new Set(fireTasks().map((t) => t.id));
	const skipped = config.cloudWorker.tasks.filter((t) => !reached.has(t.id)).map((t) => t.id);
	for (const r of fires)
		await appendTrace(ctx, {
			about: [(r.body as FireWrite).intent],
			kind: 'note',
			title: (r.body as FireWrite).did ?? 'Cloud worker started: live fired its task',
			description: `Task ${r.task} took it.${skipped.length ? ` Skipped ${skipped.join(', ')}: their tokens are not set on this live.` : ''}`,
			outcome: 'ok'
		});
}
