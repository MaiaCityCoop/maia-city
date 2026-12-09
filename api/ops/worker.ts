// I-215: a delegated intent starts its own cloud session, from live's state alone. Live asks
// GitHub, as the App, for the intent's draft PR (the cloud-draft workflow); the Maia cloud worker
// task fires on that draft, claims the intent and builds it there. A new delegation asks
// (intent.delegate), and so does an intent handed back after a red main or next (ci.ts). Where no
// App key is set (next, tests, a laptop) nothing is asked. The intent says what happened.
import { getForge } from '../forge';
import { appendTrace } from './intents';
import type { OpContext } from './registry';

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
