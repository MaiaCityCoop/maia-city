// I-215: a delegated intent starts its own cloud session, from live's state alone. Live asks
// GitHub, as the App, for the intent's draft PR (the cloud-draft workflow); the Maia cloud worker
// task fires on that draft, claims the intent and builds it there. A new delegation asks
// (intent.delegate), and so does an intent handed back after a red main or next (ci.ts). Where no
// App key is set (next, tests, a laptop) nothing is asked. The intent says what happened; a
// dispatch GitHub refuses waits in the outbox and is sent again (I-249).
import * as z from 'zod';
import { getForge } from '../forge';
import { send } from './forge-outbox';
import { appendTrace } from './intents';
import { offsetOf, paged, PAGING } from './page';
import { defineOp, type OpContext } from './registry';

/** How long a delegation may go without its draft PR before the sweep opens it. */
export const PENDING_MIN = 20;

/** Asks for the intent's draft PR, and traces the answer on the intent. */
export async function startWorker(
	ctx: OpContext,
	intent: { id: string; name: string; title: string }
) {
	if (!getForge()?.dispatch) return;
	// I-249: through the outbox: a dispatch GitHub refuses now waits there and is sent again.
	const sent = await send(ctx, {
		kind: 'dispatch',
		event: 'intent-delegated',
		payload: { intent: intent.id, name: intent.name, title: intent.title },
		subject: intent.id
	});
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
					description: 'GitHub refused the dispatch for now; live sends it again by itself.',
					outcome: 'open'
				};
	await appendTrace(ctx, { about: [intent.id], ...said });
}

export const workerOps = [
	// I-215: a draft that never opened (live's dispatch refused, the cloud-draft run failed for good)
	// leaves nothing on GitHub to see; the needs-fixing sweep asks live here and opens it.
	defineOp({
		name: 'cloud.pending',
		kind: 'query',
		description:
			`For the needs-fixing sweep: intents delegated to Claude more than ${PENDING_MIN} minutes ago that still have no PR and no live claim, oldest first, with id, name and title; the sweep opens their draft PRs.` +
			PAGING(10),
		input: z.object({ ...paged(10, 50) }),
		run: async (ctx, { limit, cursor }) => ({
			intents: await ctx.db.query<{ id: string; name: string; title: string }>(
				`SELECT i.id, 'I-' || i.seq AS name, i.title FROM intent i
				 WHERE i.delegate_to = 'claude' AND i.pr_number IS NULL
				   AND i.state IN ('idea', 'defined', 'working')
				   AND i.delegated_at < now() - make_interval(mins => $1)
				   AND NOT EXISTS (SELECT 1 FROM claim c WHERE c.intent_id = i.id AND c.expires_at > now())
				 ORDER BY i.delegated_at, i.id LIMIT $2 OFFSET $3`,
				[PENDING_MIN, limit, offsetOf(cursor)]
			)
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
