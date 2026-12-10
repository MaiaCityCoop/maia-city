// I-215: a delegated intent starts its own cloud session, from live's state alone. Live asks
// GitHub, as the App, for the intent's draft PR (the cloud-draft workflow); the Maia cloud worker
// task fires on that draft, claims the intent and builds it there. A new delegation asks
// (intent.delegate), and so does an intent handed back after a red main or next (ci.ts). Where no
// App key is set (next, tests, a laptop) nothing is asked. The intent says what happened; a
// dispatch GitHub refuses waits in the outbox and is sent again (I-249).
import * as z from 'zod';
import { fireText, getFire } from '../cloud-worker';
import { getForge } from '../forge';
import { send } from './forge-outbox';
import { appendTrace, HOLDABLE } from './intents';
import { NEED_LEVELS, waitsOf, waitText } from './needs';
import { pageOf, paged, PAGING } from './page';
import { defineOp, type OpContext } from './registry';

type Delegated = { id: string; name: string; title: string };

/** How long a delegation may go without its draft PR before the sweep opens it. */
export const PENDING_MIN = 20;

/**
 * Starts the intent's cloud worker, and traces it on the intent. I-250: with the task's token, live
 * fires the task itself with a text naming the intent; without it, it asks GitHub for the draft PR
 * that fires the task (I-215). Either goes through the outbox (I-249).
 */
async function launch(ctx: OpContext, intent: Delegated) {
	const fire = !!getFire();
	if (!fire && !getForge()?.dispatch) return;
	const sent = fire
		? await send(ctx, {
				kind: 'fire',
				intent: intent.id,
				name: intent.name,
				text: fireText(intent)
			})
		: await send(ctx, {
				kind: 'dispatch',
				event: 'intent-delegated',
				payload: { intent: intent.id, name: intent.name, title: intent.title },
				subject: intent.id
			});
	// I-287: a fire that went out is traced by the outbox, naming the task it went to.
	if (sent === 'sent' && fire) return;
	const said =
		sent === 'sent'
			? {
					kind: 'note',
					title: `Cloud worker asked for ${intent.name}: its draft PR opens on GitHub`,
					outcome: 'ok'
				}
			: {
					kind: 'note',
					title: `Cloud worker for ${intent.name} waits in the outbox`,
					description: `${fire ? 'The task' : 'GitHub'} refused it for now; live sends it again by itself.`,
					outcome: 'open'
				};
	await appendTrace(ctx, { about: [intent.id], ...said });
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
 * (I-260): a draft that never opened, oldest first.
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
 * I-259: live's schedule starts the worker again for a delegation whose draft never opened (a fire
 * the task dropped, a session that stopped before its PR), at most once per PENDING_MIN minutes: a
 * fire or dispatch for it still in the outbox, or sent since, counts. Says whom it started.
 */
export async function relaunchPending(ctx: OpContext) {
	const due = await pending(ctx);
	if (!due.length) return [];
	const asked = await ctx.db.query<{ id: string }>(
		`SELECT d.id FROM unnest($1::text[]) AS d(id)
		 WHERE EXISTS (SELECT 1 FROM forge_outbox o
		               WHERE o.key IN ('fire:' || d.id, 'dispatch:intent-delegated:' || d.id)
		                 AND (o.sent_at IS NULL OR o.sent_at > now() - make_interval(mins => $2)))`,
		[due.map((d) => d.id), PENDING_MIN]
	);
	const skip = new Set(asked.map((a) => a.id));
	const again = due.filter((d) => !skip.has(d.id));
	for (const d of again) await launch(ctx, d);
	return again.map((d) => d.name);
}

export const workerOps = [
	// I-215: a draft that never opened (live's dispatch refused, the cloud-draft run failed for good)
	// leaves nothing on GitHub to see; the needs-fixing sweep asks live here and opens it.
	defineOp({
		name: 'cloud.pending',
		kind: 'query',
		description:
			`For the needs-fixing sweep: intents delegated to Claude more than ${PENDING_MIN} minutes ago that still have no PR and no live claim and wait for no intent they need (I-260), oldest first, with id, name and title; the sweep opens their draft PRs.` +
			PAGING(10),
		input: z.object({ ...paged(10, 50) }),
		run: async (ctx, { limit, cursor }) => ({
			intents: pageOf(await pending(ctx), limit, cursor)
		})
	}),
	// I-237: live's link of an intent to its PR, not the branch name, says which PRs the sweep wakes a
	// worker for; a held lease says someone is already at work on it.
	defineOp({
		name: 'cloud.prs',
		kind: 'query',
		description:
			'For the needs-fixing sweep: of the given PR numbers, those live links to an intent that is not live or archived (intent.pr_number), ordered by PR number, each with the intent id, name and whether a session holds its claim (held); the sweep wakes a worker only for a linked PR nobody holds.',
		input: z.object({ prs: z.array(z.number().int().positive()).min(1).max(100) }),
		run: async (ctx, { prs }) => ({
			prs: await ctx.db.query<{ pr_number: number; id: string; name: string; held: boolean }>(
				`SELECT i.pr_number, i.id, 'I-' || i.seq AS name,
				        EXISTS (SELECT 1 FROM claim c WHERE c.intent_id = i.id AND c.holder IS NOT NULL
				                AND c.expires_at > now()) AS held
				 FROM intent i
				 WHERE i.pr_number = ANY($1::int[]) AND i.state NOT IN ('live', 'archived')
				 ORDER BY i.pr_number, i.seq`,
				[prs]
			)
		})
	})
];
