// I-215, I-250, I-285: a delegated intent starts its own cloud session, from live's state alone, and
// live is the only one that starts it: it fires the Maia cloud worker task through the outbox (the
// claudeTasks adapter and its budget), for a new delegation, a hand-back after a red main or next
// (ci.ts), a delegation whose draft never opened, and every wake of a PR that needs its worker
// (stall-sweep.ts). I-265: the intent actor (api/ops/intent-actor.ts) decides and fires; this module
// reads the facts a pure handler cannot (what the intent waits for, the token, a held claim, a fire
// already waiting, who is free or due) and sends it the message. Its steps are the intent's trace,
// with their causes. Without the task's token (next, tests, a laptop) no worker starts, and the
// intent says so; nothing asks GitHub.
import { getFire } from '../cloud-worker';
import { run, sendMany } from './actors';
import { HOLDABLE } from './intents';
import './intent-actor';
import { NEED_LEVELS, waitsOf, waitText } from './needs';
import type { OpContext } from './registry';

type Delegated = { id: string; name: string; title: string };
/** A message to an intent's actor (api/ops/intent-actor.ts). */
type IntentMessage = { key: string; type: string; payload?: unknown };

/** How long a delegation may go without its PR before the schedule fires its worker again. */
export const PENDING_MIN = 20;

/**
 * I-265: sends intent actors their messages and handles them now, as far as their inboxes allow:
 * one pass, then a second for the answers the outbox sent back (an effect's reply), so an op's
 * caller sees its fire's outcome before the op returns, as before the flow ran on actors.
 */
export async function tellIntents(ctx: OpContext, ms: IntentMessage[]) {
	if (!ms.length) return;
	await sendMany(
		ctx,
		ms.map((m) => ({ kind: 'intent', ...m }))
	);
	const only = ms.length === 1 ? { kind: 'intent', key: ms[0]!.key } : undefined;
	for (let pass = 0; pass < 2; pass++) await run(ctx, { budgetMs: 10_000, only });
}

/**
 * What the actor cannot read itself: whether the task's token is here, and per intent whether a
 * session holds its claim (it is at work) or a fire for it already waits in the outbox (at most one
 * start waits at a time), in one read.
 */
async function worldOf(ctx: OpContext, ids: string[]) {
	const busy = await ctx.db.query<{ id: string }>(
		`SELECT d.id FROM unnest($1::text[]) AS d(id)
		 WHERE EXISTS (SELECT 1 FROM claim c WHERE c.intent_id = d.id::uuid AND c.holder IS NOT NULL
		               AND c.expires_at > now())
		    OR EXISTS (SELECT 1 FROM forge_outbox o WHERE o.key = 'fire:' || d.id AND o.sent_at IS NULL)`,
		[ids]
	);
	const held = new Set(busy.map((b) => b.id));
	const fire = !!getFire();
	return (id: string) => ({ fire, busy: held.has(id) });
}

/** Starts the workers of these intents: a message of this type to each one's actor. */
async function launchAll(
	ctx: OpContext,
	type: string,
	intents: (Delegated & { waits?: string })[]
) {
	if (!intents.length) return;
	const w = await worldOf(
		ctx,
		intents.map((i) => i.id)
	);
	await tellIntents(
		ctx,
		intents.map((i) => ({
			key: i.id,
			type,
			payload: { name: i.name, title: i.title, waits: i.waits ?? '', ...w(i.id) }
		}))
	);
}

/** I-285: wakes the workers of intents whose PR needs them, saying which PR and why. */
export async function wakeAll(
	ctx: OpContext,
	due: { id: string; name: string; pr: number; why: string }[]
) {
	if (!due.length) return;
	const w = await worldOf(
		ctx,
		due.map((d) => d.id)
	);
	await tellIntents(
		ctx,
		due.map((d) => ({
			key: d.id,
			type: 'stalled',
			payload: { name: d.name, pr: d.pr, why: d.why.slice(0, 200), ...w(d.id) }
		}))
	);
}

/** Each of the given intents with what it still waits for (I-260), in one read. */
async function withWaits<T extends Delegated>(ctx: OpContext, rows: T[]) {
	const waits = await waitsOf(
		ctx,
		rows.map((r) => r.id)
	);
	return rows.map((r) => ({ ...r, waits: waits.get(r.id) ?? [] }));
}

/**
 * Starts the intent's cloud worker once every intent it needs has reached the need's level (I-260):
 * a delegation (delegate) and a hand-back (hand_back) call it. Until then its actor waits and says
 * for what, and startFreed frees it when the last one lands.
 */
export async function startWorker(
	ctx: OpContext,
	intent: Delegated,
	type: 'delegate' | 'hand_back' = 'delegate'
) {
	const [{ waits }] = await withWaits(ctx, [intent]);
	await launchAll(ctx, type, [{ ...intent, waits: waitText(waits) }]);
}

/** The delegations nobody works on yet: delegated to Claude, no PR, no live claim (I-260). */
const FREE_DELEGATIONS = `i.delegate_to = 'claude' AND i.pr_number IS NULL AND i.state = ANY($1::text[])
	AND NOT EXISTS (SELECT 1 FROM claim c WHERE c.intent_id = i.id AND c.holder IS NOT NULL AND c.expires_at > now())`;

/** At most this many delegations are read at once: the ones a landing frees, or the sweep's. */
const DELEGATIONS_MAX = 200;

/** Whether an intent in this state meets a need of this level. */
const meets = (level: string, state: string) =>
	state === 'live' || (level === 'merged' && ['merged', 'proposal', 'shipping'].includes(state));

/**
 * I-260: an intent moved from one state to another (moved: its id); start the worker of every free delegation whose
 * need on it this move met, and that now waits for nothing else. moveIntent calls it on every move
 * to merged or further, so a 'live' need starts its worker when the intent reaches live.
 */
export async function startFreed(ctx: OpContext, moved: string, from: string, to: string) {
	// I-265: its own actor hears that it landed, if it has one that has not ended.
	const [own] = await ctx.db.query(
		`SELECT 1 FROM actor WHERE kind = 'intent' AND key = $1 AND state <> 'done'`,
		[moved]
	);
	if (own) await tellIntents(ctx, [{ key: moved, type: 'landed', payload: {} }]);
	const levels = NEED_LEVELS.filter((l) => meets(l, to) && !meets(l, from));
	if (!levels.length) return;
	const needing = await ctx.db.query<Delegated>(
		`SELECT i.id, 'I-' || i.seq AS name, i.title FROM intent i
		 JOIN intent_need n ON n.intent_id = i.id AND n.need_id = $2 AND n.level = ANY($3::text[])
		 WHERE ${FREE_DELEGATIONS}
		 ORDER BY i.delegated_at, i.id LIMIT $4`,
		[HOLDABLE, moved, levels, DELEGATIONS_MAX]
	);
	const free = (await withWaits(ctx, needing)).filter((r) => !r.waits.length);
	await launchAll(
		ctx,
		'freed',
		free.map(({ id, name, title }) => ({ id, name, title }))
	);
}

/**
 * Delegations more than PENDING_MIN minutes old that are still free and wait for no intent they need
 * (I-260): a PR that never opened, oldest first.
 */
async function pending(ctx: OpContext): Promise<Delegated[]> {
	const due = await ctx.db.query<Delegated>(
		`SELECT i.id, 'I-' || i.seq AS name, i.title FROM intent i
		 WHERE ${FREE_DELEGATIONS} AND i.delegated_at < now() - make_interval(mins => $2)
		 ORDER BY i.delegated_at, i.id LIMIT $3`,
		[HOLDABLE, PENDING_MIN, DELEGATIONS_MAX]
	);
	const free = (await withWaits(ctx, due)).filter((r) => !r.waits.length);
	return free.map(({ id, name, title }) => ({ id, name, title }));
}

/**
 * I-259: live's schedule starts the worker again for a delegation whose PR never opened (a fire the
 * task dropped, a session that stopped before its PR), at most once per PENDING_MIN minutes: a fire
 * for it still in the outbox, or sent since, counts. Without the task's token it does nothing (the
 * delegation already said so). Says whom it started.
 */
export async function relaunchPending(ctx: OpContext) {
	if (!getFire()) return [];
	const due = await pending(ctx);
	if (!due.length) return [];
	const asked = await ctx.db.query<{ id: string }>(
		`SELECT d.id FROM unnest($1::text[]) AS d(id)
		 WHERE EXISTS (SELECT 1 FROM forge_outbox o
		               WHERE o.key = 'fire:' || d.id
		                 AND (o.sent_at IS NULL OR o.sent_at > now() - make_interval(mins => $2)))`,
		[due.map((d) => d.id), PENDING_MIN]
	);
	const skip = new Set(asked.map((a) => a.id));
	const again = due.filter((d) => !skip.has(d.id));
	await launchAll(ctx, 'relaunch', again);
	return again.map((d) => d.name);
}
