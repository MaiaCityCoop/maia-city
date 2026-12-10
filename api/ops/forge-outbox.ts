// I-249: every GitHub write live makes goes through here. A write is a row in forge_outbox first,
// keyed so that unsent duplicates merge (the newest wins: one 'maia judge' per commit, one dispatch
// per event and subject). It is sent at once when the budget allows, else by the drain on Neon's
// schedule (/jobs/forge-outbox). The budget stays under GitHub's limits for content-creating
// requests (about 80 a minute, 500 an hour per App), so no loop or burst in live can spend them;
// a refused write (403, 429, a network error) waits with backoff and is sent again, never lost.
// I-250: fires of the cloud worker's scheduled task go through here too, under the task's own
// budget and pause; a write to one service never waits for the other.
// I-261: a row names its adapter (github, claudeTasks), whose budget it spends, and an actor's
// effect names the message its answer comes back as (reply); the actor engine drains it each minute.
// I-262: mail goes through here too (the postmark adapter); a send's answer carries Postmark's id.
// I-264: so do Zernio's writes (a post's publish, read, reschedule, cancel), whose answer is Zernio's
// word on the post, and a post's link to its live URL, a write to our own store.
// I-267: Polar's writes (billing's sync, reconcile, a customer's state, invoices) and the brain's
// upkeep cycle go through here too, each adapter under its own budget, sent with the context.
import { type Adapter, adapterOf } from '../actors';
import { getFire } from '../cloud-worker';
import { config } from '../config';
import { type AutoMerge, type Check, getForge, noOpenPr, type PrWrite } from '../forge';
import type { Action } from '../reconcile';
import { canonical } from '../gates';
import { log } from '../log';
import { deliverMail, type MailWrite } from '../mail';
import { getPublisher, type PublishInput } from '../zernio';
import { allTasksRoom, deliverFire, taskRoom, throttled, traceStarts } from './fire-tasks';
import type { OpContext } from './registry';
import { alone } from './tx';
import { polarReady } from './billing';
import type { PolarWrite } from './billing-events';
import { upkeep } from './brain-upkeep';

/** GitHub's sends per window, below its secondary limits (80 a minute, 500 an hour). */
export const BUDGET = { perMinute: 60, perHour: 400 };
/** Each adapter's budget; which kinds go through which adapter is declared in api/actors. The flow
 *  view draws it on the outbox (I-317). */
export const SERVICE: Record<Adapter, { perMinute: number; perHour: number; alone?: true }> = {
	github: BUDGET,
	// I-350: one drain at a time reads the tasks' room and fires, or two would both spend it.
	claudeTasks: { perMinute: 10, perHour: config.cloudWorker.firesPerHour, alone: true },
	// Postmark allows far more; this only keeps a loop from mailing thousands.
	postmark: { perMinute: 120, perHour: 2000 },
	zernio: { perMinute: 30, perHour: 600 },
	stories: { perMinute: 600, perHour: 36_000 },
	polar: { perMinute: 30, perHour: 600 },
	brain: { perMinute: 2, perHour: 12 }
};
type Service = Adapter;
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
	| ({ kind: 'pr' } & PrWrite) // I-299: an intent's PR, opened or updated; one per branch
	/** I-250, I-285: a fire naming the intent it starts or wakes; I-287: did is its trace title. */
	| { kind: 'fire'; intent: string; text: string; did?: string }
	/** I-262: one mail of a flow, sent once (its id is its mail actor's key). */
	| { kind: 'mail'; mail: MailWrite }
	/** I-264: a post to Zernio, keyed by our post id (its Idempotency-Key and externalId). */
	| { kind: 'publish'; post: string; input: PublishInput }
	| { kind: 'read'; post: string; externalId: string }
	| { kind: 'reschedule'; post: string; externalId: string; scheduledFor: string; timezone: string }
	| { kind: 'cancel'; post: string; externalId: string }
	/** I-264: a posted post's live URL as an artifact the post points at (our own store). */
	| { kind: 'link'; post: string; platform: string; url: string }
	/** I-267: one write to Polar, made by the billing actor. */
	| PolarWrite
	/** I-267: one cycle of the brain's upkeep (it runs only what is due). */
	| { kind: 'upkeep' };

/** The writes that are about one post: one unsent write of each kind per post. */
const POST_WRITES = ['publish', 'read', 'reschedule', 'cancel', 'link'] as const;
type PostWrite = Extract<Write, { kind: (typeof POST_WRITES)[number] }>;
const isPostWrite = (w: Write): w is PostWrite =>
	(POST_WRITES as readonly string[]).includes(w.kind);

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
	if (w.kind === 'mail') return `mail:${w.mail.id}`;
	if (isPostWrite(w)) return `${w.kind}:${w.post}`;
	if (w.kind === 'polar')
		return `polar:${w.op}${'user' in w ? `:${w.user}` : 'order' in w ? `:${w.order}` : ''}`;
	if (w.kind === 'upkeep') return 'upkeep:brain';
	if (w.kind === 'automerge') return `automerge:${w.pr.number}`;
	if (w.kind === 'pr') return `pr:${w.branch}`;
	if (w.kind === 'heal') return `heal:${healSubject(w.action)}`;
	return `dispatch:${w.event}:${w.subject ?? canonical(w.payload)}`;
}

type Row = { id: string; kind: Write['kind']; body: Write; attempts: number; seq: number };

const serviceOf = adapterOf;
/** Whether this environment can send to the service at all; mail, posts and upkeep always can. */
const reachable = (s: Service) =>
	s === 'claudeTasks' ? !!getFire() : s === 'github' ? !!getForge() : s !== 'polar' || polarReady();

/**
 * Who an effect's answer goes to: an actor instance and the message type it comes back as. I-275:
 * with the message that emitted the effect (cause) and its trip's correlation, so the answer stays
 * on that trip.
 */
export type Reply = {
	kind: string;
	key: string;
	type: string;
	cause?: string;
	correlation?: string;
};

/** A statement, on the pool or inside a transaction (the actor engine commits effects with its step). */
export type Exec = (sql: string, params?: unknown[]) => Promise<unknown>;

/**
 * Records writes in one statement, without sending: unsent duplicates merge (the newest body wins, a
 * reply is kept). Writes to a service this environment cannot reach are left out; says which were kept.
 */
export async function enqueue(q: Exec, writes: { write: Write; reply?: Reply }[]) {
	const ws = writes.filter((w) => reachable(serviceOf(w.write.kind)));
	if (!ws.length) return ws;
	await q(
		`INSERT INTO forge_outbox (key, kind, adapter, body, reply)
		 SELECT k, kind, adapter, body, reply
		 FROM unnest($1::text[], $2::text[], $3::text[], $4::jsonb[], $5::jsonb[])
		   AS u(k, kind, adapter, body, reply)
		 ON CONFLICT (key) WHERE sent_at IS NULL
		 DO UPDATE SET body = excluded.body, reply = coalesce(excluded.reply, forge_outbox.reply)`,
		[
			ws.map((w) => keyOf(w.write)),
			ws.map((w) => w.write.kind),
			ws.map((w) => serviceOf(w.write.kind)),
			ws.map((w) => JSON.stringify(w.write)),
			ws.map((w) => (w.reply ? JSON.stringify(w.reply) : null))
		]
	);
	return ws;
}

/** Records the write and sends what the budget allows now. */
export async function send(ctx: OpContext, w: Write): Promise<Sent> {
	if (!reachable(serviceOf(w.kind))) return 'none';
	const [row] = await ctx.db.query<{ id: string }>(
		`INSERT INTO forge_outbox (key, kind, adapter, body) VALUES ($1, $2, $3, $4::jsonb)
		 ON CONFLICT (key) WHERE sent_at IS NULL DO UPDATE SET body = excluded.body
		 RETURNING id`,
		[keyOf(w), w.kind, serviceOf(w.kind), JSON.stringify(w)]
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
	const ws = await enqueue(
		(sql, params) => ctx.db.query(sql, params),
		writes.map((write) => ({ write }))
	);
	if (ws.length) await drain(ctx);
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
		 WHERE adapter = $1 AND (sent_at IS NULL OR sent_at > now() - interval '1 hour')`,
		[s]
	);
	if (n?.throttled) return 0;
	const { perMinute, perHour } = SERVICE[s];
	const total = Math.min(perMinute - n!.minute, perHour - n!.hour);
	// I-287: fires also stay within what the worker tasks have left this hour, together.
	const tasks = s === 'claudeTasks' ? await allTasksRoom(ctx) : total;
	return Math.max(0, Math.min(total, tasks));
}

/** A refused or failed send is tried again after 30 s, 60 s, 120 s ... up to 15 minutes. */
const backoffS = (attempts: number) => Math.min(30 * 2 ** (attempts - 1), MAX_BACKOFF_S);

/** I-264: a post's link, once: the artifact is made only while the post points at none. */
async function link(ctx: OpContext, w: Extract<Write, { kind: 'link' }>) {
	await ctx.db.query(
		`WITH a AS (
		   INSERT INTO artifact (id, kind, title, url, created_by)
		   SELECT gen_random_uuid(), 'other', $2, $3, 'zernio' FROM content_post
		   WHERE id = $1 AND artifact_id IS NULL RETURNING id)
		 UPDATE content_post p SET artifact_id = a.id, updated_at = now() FROM a WHERE p.id = $1`,
		[w.post, `${w.platform} post`, w.url]
	);
}

/** I-264: a post's write to Zernio; its answer (a Publication) goes back to the post actor. */
async function deliverPost(ctx: OpContext, w: PostWrite): Promise<unknown> {
	if (w.kind === 'link') return link(ctx, w);
	const zernio = getPublisher();
	if (w.kind === 'publish') return zernio.publish(w.input);
	if (w.kind === 'read') return zernio.read(w.externalId);
	if (w.kind === 'reschedule') return zernio.reschedule(w.externalId, w.scheduledFor, w.timezone);
	return zernio.cancel(w.externalId);
}

/** Sends one write; an object it answers rides on the reply to the actor that asked (I-262). */
async function deliver(ctx: OpContext, w: Write, left: Map<string, number>): Promise<unknown> {
	if (w.kind === 'mail') return deliverMail(w.mail);
	if (isPostWrite(w)) return deliverPost(ctx, w);
	// Loaded at call time: billing's webhook sends the billing actor messages (actors -> outbox), so a
	// static import of billing-events would close an import cycle (I-183).
	if (w.kind === 'polar') return (await import('./billing-events')).polarWrite(ctx, w);
	if (w.kind === 'upkeep') return upkeep(ctx);
	// I-287: the worker task with the most left takes it; its answer names the task.
	if (w.kind === 'fire') return { task: await deliverFire(w, left) };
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
	if (w.kind === 'pr') return { number: await (forge.openPr ?? noOpenPr)(w) };
	if (!forge.dispatch) throw new Error('no_dispatch');
	return forge.dispatch(w.event, w.payload);
}

type Failed = { id: string; error: string; wait: number };
const NONE = { sent: [] as Delivered[], failed: [] as Failed[] };
/** A sent row with what its service answered, as the reply carries it (an object, or nothing). */
type Delivered = Row & { result: Record<string, unknown> | null; task?: string };
const answerOf = (r: unknown) =>
	r && typeof r === 'object' && !Array.isArray(r) ? (r as Record<string, unknown>) : null;

/**
 * Sends the taken rows one by one. When the service says slow down (403, 429), the rest of the batch
 * waits too instead of asking again at once.
 */
async function deliverAll(ctx: OpContext, rows: Row[], left: Map<string, number>) {
	const sent: Delivered[] = [];
	const failed: Failed[] = [];
	for (const [i, row] of rows.entries()) {
		let result: unknown = null;
		const failure = await deliver(ctx, row.body, left).then(
			(r) => {
				result = r;
				return null;
			},
			(e: Error) => e
		);
		if (!failure) {
			const answer = answerOf(result);
			sent.push({ ...row, result: answer, task: answer?.task as string | undefined });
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
 * merged in) stays unsent: it goes next. A sent row an actor is waiting on answers it with a message
 * (I-261). A failed row waits its backoff; one that only waited behind a refusal keeps its attempt
 * count.
 */
async function record(ctx: OpContext, sent: Delivered[], failed: Failed[]) {
	if (sent.length)
		await ctx.db.query(
			`WITH done AS (
			   UPDATE forge_outbox o SET sent_at = now(), error = NULL, task = s.task
			   FROM unnest($1::uuid[], $2::jsonb[], $3::jsonb[], $4::text[]) AS s(id, body, result, task)
			   WHERE o.id = s.id AND o.body = s.body
			   RETURNING o.key, o.reply, s.result)
			 INSERT INTO actor_message (id, kind, key, type, payload, cause, correlation)
			 SELECT r.id, reply->>'kind', reply->>'key', reply->>'type',
			        coalesce(result, '{}'::jsonb) || jsonb_build_object('ok', true, 'effect', key),
			        (reply->>'cause')::uuid, coalesce((reply->>'correlation')::uuid, r.id)
			 FROM done CROSS JOIN LATERAL (SELECT gen_random_uuid() AS id) r WHERE reply IS NOT NULL`,
			[
				sent.map((r) => r.id),
				sent.map((r) => JSON.stringify(r.body)),
				sent.map((r) => (r.result ? JSON.stringify(r.result) : null)),
				sent.map((r) => r.task ?? null)
			]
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
	const n = Math.min(max, await room(ctx, s));
	const rows = n
		? await ctx.db.query<Row>(
				`UPDATE forge_outbox SET not_before = now() + make_interval(secs => $2)
				 WHERE id IN (SELECT id FROM forge_outbox
				              WHERE sent_at IS NULL AND not_before <= now() AND adapter = $3
				              ORDER BY seq LIMIT $1 FOR UPDATE SKIP LOCKED)
				 RETURNING id, kind, body, attempts, seq::float8 AS seq`,
				[n, LEASE_S, s]
			)
		: [];
	// RETURNING keeps no order: oldest first, as they were taken.
	rows.sort((a, b) => a.seq - b.seq);
	const left = s === 'claudeTasks' && rows.length ? await taskRoom(ctx) : new Map<string, number>();
	const done = await deliverAll(ctx, rows, left);
	await record(ctx, done.sent, done.failed);
	return done;
}

/**
 * Sends due writes, each service under its own budget (GitHub's, the task's, Postmark's); up to max
 * each. Each row is taken under a short lease, so two drains never send the same row. Says what it
 * did and what waits.
 */
export async function drain(ctx: OpContext, max = 20) {
	const done = { sent: 0, failed: 0 };
	for (const s of (Object.keys(SERVICE) as Service[]).filter(reachable)) {
		const go = (c: OpContext) => drainService(c, s, max);
		// I-350: a service drained alone is skipped while another drain holds it.
		const r = SERVICE[s].alone ? await alone(ctx, `outbox:${s}`, go, NONE) : await go(ctx);
		await traceStarts(ctx, r.sent);
		done.sent += r.sent.length;
		done.failed += r.failed.length;
	}
	const [left] = await ctx.db.query<{ n: number }>(
		'SELECT count(*)::int AS n FROM forge_outbox WHERE sent_at IS NULL'
	);
	return { ...done, pending: left!.n };
}

/** The drain of the engine's pass on Neon's schedule: sends what waits, forgets sent rows after a day. */
export async function drainJob(ctx: OpContext) {
	const done = await drain(ctx, BUDGET.perMinute);
	await ctx.db.query(`DELETE FROM forge_outbox WHERE sent_at < now() - interval '1 day'`);
	return done;
}
