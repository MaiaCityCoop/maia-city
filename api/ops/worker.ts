// I-215: a delegated intent starts its own cloud session, from live's state alone. Live asks
// GitHub, as the App, for the intent's draft PR (the cloud-draft workflow); the Maia cloud worker
// task fires on that draft, claims the intent and builds it there. A new delegation asks
// (intent.delegate), and so does an intent handed back after a red main or next (ci.ts). Where no
// App key is set (next, tests, a laptop) nothing is asked. The intent says what happened.
import * as z from 'zod';
import { getForge } from '../forge';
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
	const dispatch = getForge()?.dispatch;
	if (!dispatch) return;
	const said = await dispatch('intent-delegated', {
		intent: intent.id,
		name: intent.name,
		title: intent.title
	}).then(
		() => ({
			kind: 'note',
			title: `Cloud worker asked for ${intent.name}: its draft PR opens on GitHub`,
			outcome: 'ok'
		}),
		(err: Error) => ({
			kind: 'tried',
			title: `Cloud worker not started for ${intent.name}`,
			description: err.message.slice(0, 280),
			outcome: 'fail'
		})
	);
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
	})
];
