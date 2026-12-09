// I-249: every GitHub write live makes goes through here. A write is a row in forge_outbox first,
// keyed so that unsent duplicates merge (the newest wins: one 'maia judge' per commit, one dispatch
// per event and subject). It is sent at once when the budget allows, else by the drain on Neon's
// schedule (/jobs/forge-outbox). The budget stays under GitHub's limits for content-creating
// requests (about 80 a minute, 500 an hour per App), so no loop or burst in live can spend them;
// a refused write (403, 429, a network error) waits with backoff and is sent again, never lost.
// I-250: fires of the cloud worker's scheduled task go through here too, under the task's own
// budget and pause; a write to one service never waits for the other.
import { getFire } from '../cloud-worker';
import { config } from '../config';
import { type AutoMerge, type Check, getForge } from '../forge';
import type { Action } from '../reconcile';
import { canonical } from '../gates';
import { log } from '../log';
import type { OpContext } from './registry';

/** GitHub's sends per window, below its secondary limits (80 a minute, 500 an hour). */
export const BUDGET = { perMinute: 60, perHour: 400 };
/** The services writes go to, each with the kinds it takes and its budget. */
const SERVICE = {
	github: { kinds: ['check', 'dispatch', 'automerge', 'heal'], ...BUDGET },
	task: { kinds: ['fire'], perMinute: 10, perHour: config.cloudWorker.firesPerHour }
} as const;
type Service = keyof typeof SERVICE;
/** How long a row a drain took stays its own before another drain may take it. */
const LEASE_S = 60;
/** The longest wait before a refused write is tried again. */
const MAX_BACKOFF_S = 15 * 60;

export type Write =
	| { kind: 'check'; check: Check }
	| {
			kind: 'dispatch';
			event: string;
			payload: Record<string, unknown>;
			/** What makes two dispatches the same; the payload when left out. */
			subject?: string;
	  }
	/** I-251: switch a PR's auto-merge on (or merge it when it is already clean). */
	| { kind: 'automerge'; pr: AutoMerge }
	/** I-252: one action of the healing pass (re-run, cancel, start, reopen, land, drop). */
	| { kind: 'heal'; action: Exclude<Action, { do: 'alarm' }> }
	/** I-250: a fire of the cloud worker's task, naming the intent it starts. */
	| { kind: 'fire'; intent: string; text: string };

/** sent: the service has it; queued: it waits in the outbox; none: no forge here (tests, next). */
export type Sent = 'sent' | 'queued' | 'none';

/** What one healing action is about: a run, a PR, or a workflow on a branch. */
const healSubject = (a: Exclude<Action, { do: 'alarm' }>) =>
	a.do === 'rerun' || a.do === 'cancel'
		? `${a.do}:${a.run}`
		: a.do === 'dispatch'
			? `dispatch:${a.workflow}@${a.ref}`
			: `${a.do}:${a.pr}`;

/** Two unsent writes with the same key are one: the newest body wins. */
export function keyOf(w: Write): string {
	if (w.kind === 'check') return `check:${w.check.sha}:${w.check.name}`;
	if (w.kind === 'fire') return `fire:${w.intent}`;
	if (w.kind === 'automerge') return `automerge:${w.pr.number}`;
	if (w.kind === 'heal') return `heal:${healSubject(w.action)}`;
	return `dispatch:${w.event}:${w.subject ?? canonical(w.payload)}`;
}

type Row = { id: string; kind: Write['kind']; body: Write; attempts: number; at: number };

const serviceOf = (kind: Write['kind']): Service => (kind === 'fire' ? 'task' : 'github');
/** Whether this environment can send to the service at all (live only, or a test's recorder). */
const reachable = (s: Service) => (s === 'task' ? !!getFire() : !!getForge());

/** Records the write and sends what the budget allows now. */
export async function send(ctx: OpContext, w: Write): Promise<Sent> {
	if (!reachable(serviceOf(w.kind))) return 'none';
	const [row] = await ctx.db.query<{ id: string }>(
		`INSERT INTO forge_outbox (key, kind, body) VALUES ($1, $2, $3::jsonb)
		 ON CONFLICT (key) WHERE sent_at IS NULL DO UPDATE SET body = excluded.body
		 RETURNING id`,
		[keyOf(w), w.kind, JSON.stringify(w)]
	);
	await drain(ctx);
	const [after] = await ctx.db.query<{ sent: boolean }>(
		'SELECT sent_at IS NOT NULL AS sent FROM forge_outbox WHERE id = $1',
		[row!.id]
	);
	return after?.sent ? 'sent' : 'queued';
}

/**
 * I-252: records many writes in one statement (a healing pass's actions), then sends what the
 * budget allows. Says how many were recorded; none where the service cannot be reached.
 */
export async function sendAll(ctx: OpContext, writes: Write[]): Promise<number> {
	const ws = writes.filter((w) => reachable(serviceOf(w.kind)));
	if (!ws.length) return 0;
	await ctx.db.query(
		`INSERT INTO forge_outbox (key, kind, body)
		 SELECT k, kind, body FROM unnest($1::text[], $2::text[], $3::jsonb[]) AS u(k, kind, body)
		 ON CONFLICT (key) WHERE sent_at IS NULL DO UPDATE SET body = excluded.body`,
		[ws.map(keyOf), ws.map((w) => w.kind), ws.map((w) => JSON.stringify(w))]
	);
	await drain(ctx);
	return ws.length;
}

/**
 * How many more sends a service's budget allows right now: none while its last refusal (403, 429)
 * still waits out its backoff, so a burst of new writes never asks a service that said slow down.
 */
async function room(ctx: OpContext, s: Service): Promise<number> {
	const [n] = await ctx.db.query<{ minute: number; hour: number; throttled: boolean }>(
		`SELECT count(*) FILTER (WHERE sent_at > now() - interval '1 minute')::int AS minute,
		        count(*) FILTER (WHERE sent_at > now() - interval '1 hour')::int AS hour,
		        bool_or(sent_at IS NULL AND not_before > now() AND error ~ ': (403|429)') AS throttled
		 FROM forge_outbox
		 WHERE kind = ANY($1::text[]) AND (sent_at IS NULL OR sent_at > now() - interval '1 hour')`,
		[SERVICE[s].kinds]
	);
	if (n?.throttled) return 0;
	const { perMinute, perHour } = SERVICE[s];
	return Math.max(0, Math.min(perMinute - n!.minute, perHour - n!.hour));
}

/** A refused or failed send is tried again after 30 s, 60 s, 120 s ... up to 15 minutes. */
const backoffS = (attempts: number) => Math.min(30 * 2 ** (attempts - 1), MAX_BACKOFF_S);

/** The service said slow down: the rest of this drain waits too. */
const throttled = (e: Error) => /: (403|429)\b/.test(e.message);

async function deliver(w: Write) {
	if (w.kind === 'fire') {
		const fire = getFire();
		if (!fire) throw new Error('no_fire');
		return fire(w.text);
	}
	const forge = getForge();
	if (!forge) throw new Error('no_forge');
	if (w.kind === 'check') return forge.check(w.check);
	if (w.kind === 'automerge') {
		if (!forge.autoMerge) throw new Error('no_auto_merge');
		return forge.autoMerge(w.pr);
	}
	if (w.kind === 'heal') {
		if (!forge.heal) throw new Error('no_heal');
		return forge.heal(w.action);
	}
	if (!forge.dispatch) throw new Error('no_dispatch');
	return forge.dispatch(w.event, w.payload);
}

type Failed = { id: string; error: string; wait: number };

/**
 * Sends the taken rows one by one. When the service says slow down (403, 429), the rest of the batch
 * waits too instead of asking again at once.
 */
async function deliverAll(rows: Row[]) {
	const sent: Row[] = [];
	const failed: Failed[] = [];
	for (const [i, row] of rows.entries()) {
		const failure = await deliver(row.body).then(
			() => null,
			(e: Error) => e
		);
		if (!failure) {
			sent.push(row);
			continue;
		}
		log('warn', 'forge.write_refused', { key: keyOf(row.body), error: failure });
		failed.push({
			id: row.id,
			error: failure.message.slice(0, 500),
			wait: backoffS(row.attempts + 1)
		});
		if (!throttled(failure)) continue;
		const rest = rows.slice(i + 1);
		failed.push(
			...rest.map((r) => ({
				id: r.id,
				error: 'waits: the service said slow down',
				wait: backoffS(1)
			}))
		);
		break;
	}
	return { sent, failed };
}

/**
 * What a drain did, in two statements. A sent row whose body changed on the way (a newer write
 * merged in) stays unsent: it goes next. A failed row waits its backoff; one that only waited
 * behind a refusal keeps its attempt count.
 */
async function record(ctx: OpContext, sent: Row[], failed: Failed[]) {
	if (sent.length)
		await ctx.db.query(
			`UPDATE forge_outbox o SET sent_at = now(), error = NULL
			 FROM unnest($1::uuid[], $2::jsonb[]) AS s(id, body)
			 WHERE o.id = s.id AND o.body = s.body`,
			[sent.map((r) => r.id), sent.map((r) => JSON.stringify(r.body))]
		);
	if (failed.length)
		await ctx.db.query(
			`UPDATE forge_outbox o
			 SET attempts = o.attempts + CASE WHEN f.error LIKE 'waits:%' THEN 0 ELSE 1 END,
			     error = CASE WHEN f.error LIKE 'waits:%' THEN o.error ELSE f.error END,
			     not_before = now() + make_interval(secs => f.wait)
			 FROM unnest($1::uuid[], $2::text[], $3::int[]) AS f(id, error, wait)
			 WHERE o.id = f.id`,
			[failed.map((f) => f.id), failed.map((f) => f.error), failed.map((f) => f.wait)]
		);
}

/** Sends one service's due writes, oldest first, as far as its budget allows; up to max. */
async function drainService(ctx: OpContext, s: Service, max: number) {
	if (!reachable(s)) return { sent: 0, failed: 0 };
	const n = Math.min(max, await room(ctx, s));
	const rows = n
		? await ctx.db.query<Row>(
				`UPDATE forge_outbox SET not_before = now() + make_interval(secs => $2)
				 WHERE id IN (SELECT id FROM forge_outbox
				              WHERE sent_at IS NULL AND not_before <= now() AND kind = ANY($3::text[])
				              ORDER BY created_at, id LIMIT $1 FOR UPDATE SKIP LOCKED)
				 RETURNING id, kind, body, attempts, extract(epoch FROM created_at)::float8 AS at`,
				[n, LEASE_S, SERVICE[s].kinds]
			)
		: [];
	// RETURNING keeps no order: oldest first, as they were taken.
	rows.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
	const { sent, failed } = await deliverAll(rows);
	await record(ctx, sent, failed);
	return { sent: sent.length, failed: failed.length };
}

/**
 * Sends due writes, GitHub's and the task's each under its own budget; up to max each. Each row is
 * taken under a short lease, so two drains never send the same row. Says what it did and what waits.
 */
export async function drain(ctx: OpContext, max = 20) {
	const github = await drainService(ctx, 'github', max);
	const task = await drainService(ctx, 'task', max);
	const [left] = await ctx.db.query<{ n: number }>(
		'SELECT count(*)::int AS n FROM forge_outbox WHERE sent_at IS NULL'
	);
	return {
		sent: github.sent + task.sent,
		failed: github.failed + task.failed,
		pending: left!.n
	};
}

/** The drain on Neon's schedule: sends what waits, and forgets sent rows older than a day. */
export async function drainJob(ctx: OpContext) {
	const done = await drain(ctx, BUDGET.perMinute);
	await ctx.db.query(`DELETE FROM forge_outbox WHERE sent_at < now() - interval '1 day'`);
	return done;
}
