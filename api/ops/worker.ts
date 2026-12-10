// I-215, I-250, I-285: a delegated intent starts its own cloud session, from live's state alone, and
// live is the only one that starts it: it fires the Maia cloud worker task through the outbox (the
// claudeTasks adapter and its budget), for a new delegation, a hand-back after a red main or next
// (ci.ts), a delegation whose draft never opened, and every wake of a PR that needs its worker
// (stall-sweep.ts). Each fire is a trace record on the intent with its cause. Without the task's
// token (next, tests, a laptop) no worker starts, and the intent says so; nothing asks GitHub.
import { fireText, getFire, wakeText } from '../cloud-worker';
import { send } from './forge-outbox';
import { appendTrace, HOLDABLE } from './intents';
import { NEED_LEVELS, waitsOf, waitText } from './needs';
import type { OpContext } from './registry';

type Delegated = { id: string; name: string; title: string };

/** How long a delegation may go without its PR before the schedule fires its worker again. */
export const PENDING_MIN = 20;

/**
 * Fires the task with this text through the outbox (I-249) and traces it on the intent: started
 * (by the outbox, naming the task that took it, I-287), or waiting in the outbox. Without the task's token nothing is fired and the intent says so. At
 * most one start per intent waits at a time, and none is fired while a session holds its claim:
 * that session is at work, and a second one would only find the claim taken.
 */
async function fire(
	ctx: OpContext,
	intent: { id: string; name: string },
	text: string,
	did: string
) {
	const [busy] = await ctx.db.query<{ held: boolean; waiting: boolean }>(
		`SELECT EXISTS (SELECT 1 FROM claim c WHERE c.intent_id = $1::uuid AND c.holder IS NOT NULL
		                AND c.expires_at > now()) AS held,
		        EXISTS (SELECT 1 FROM forge_outbox o
		                WHERE o.key = 'fire:' || $2::text AND o.sent_at IS NULL) AS waiting`,
		[intent.id, intent.id]
	);
	if (busy?.held || busy?.waiting) return;
	if (!getFire()) {
		await appendTrace(ctx, {
			about: [intent.id],
			kind: 'note',
			title: `No cloud worker can start for ${intent.name}`,
			description: 'Live holds no token for the Maia cloud worker task here, so nothing starts it.',
			outcome: 'open'
		});
		return;
	}
	const sent = await send(ctx, { kind: 'fire', intent: intent.id, text, did });
	// I-287: a fire a task took is traced by the outbox with did, naming the task.
	if (sent === 'sent') return;
	await appendTrace(ctx, {
		about: [intent.id],
		kind: 'note',
		title: `Cloud worker for ${intent.name} waits in the outbox`,
		description: 'The task refused it for now; live sends it again by itself.',
		outcome: 'open'
	});
}

/** Starts the intent's cloud worker: a fire naming the intent and its branch. */
const launch = (ctx: OpContext, intent: Delegated) =>
	fire(
		ctx,
		intent,
		fireText(intent),
		`Cloud worker started for ${intent.name}: live fired its task`
	);

/** I-285: wakes the worker of an intent whose PR needs it, saying which PR and why. */
export const wake = (
	ctx: OpContext,
	intent: { id: string; name: string },
	pr: number,
	why: string
) =>
	fire(
		ctx,
		intent,
		wakeText(intent, pr, why),
		`Cloud worker woken for ${intent.name}: PR #${pr}, ${why}`
	);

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
 * a delegation and a hand-back call it. Until then the intent says what it waits for, and
 * startFreed starts it when the last one lands.
 */
export async function startWorker(ctx: OpContext, intent: Delegated) {
	const [{ waits }] = await withWaits(ctx, [intent]);
	if (!waits.length) return launch(ctx, intent);
	await appendTrace(ctx, {
		about: [intent.id],
		kind: 'note',
		title: `Waits for ${waitText(waits)}: its worker starts when they land`,
		description: 'It needs them (intent.needs); live starts its worker when the last one lands.',
		outcome: 'open'
	});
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
 * I-260: an intent moved from one state to another; start the worker of every free delegation whose
 * need on it this move met, and that now waits for nothing else. moveIntent calls it on every move
 * to merged or further, so a 'live' need starts its worker when the intent reaches live.
 */
export async function startFreed(ctx: OpContext, moved: string, from: string, to: string) {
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
	for (const r of free) await launch(ctx, r);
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
	for (const d of again) await launch(ctx, d);
	return again.map((d) => d.name);
}
