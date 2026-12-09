// I-250: live starts the cloud worker itself. The worker is a Claude Code scheduled task; its run
// API takes a text, and the task's instructions (cloud/worker.md) read a text naming an intent as
// "start the work on branch avenMAIA/i-<n>". The task's token is a registry secret; without it
// (every environment but live, tests) nothing can be fired and live dispatches to GitHub instead.
import { config } from './config';
import { credential, egress } from './services';

/** Fires the task once with this text; tests install a recorder. */
export type Fire = (text: string) => Promise<void>;

let installed: Fire | null = null;

/** Tests (and only tests) install a fire. */
export function setFire(f: Fire | null) {
	installed = f;
}

/** The fire, or null where the task's token is not set. */
export function getFire(): Fire | null {
	if (installed) return installed;
	return credential('cloudWorkerFire') ? fireTask : null;
}

/** One POST to the task's run API. Never retried here: a fire has no idempotency key. */
async function fireTask(text: string) {
	const token = credential('cloudWorkerFire');
	if (!token) throw new Error('no_fire_token');
	const { task, fireUrl } = config.cloudWorker;
	const res = await egress('claudeTasks', `${fireUrl}/${task}/fire`, {
		method: 'POST',
		headers: {
			authorization: `Bearer ${token}`,
			'anthropic-version': '2023-06-01',
			'anthropic-beta': 'experimental-cc-routine-2026-04-01',
			'content-type': 'application/json'
		},
		body: JSON.stringify({ text })
	});
	if (!res.ok) throw new Error(`claude /fire: ${res.status}`);
}

/** The text a delegated intent's worker starts from. */
export function fireText(intent: { id: string; name: string; title: string }) {
	const n = intent.name.replace(/^I-/, '');
	return `Start intent ${intent.name} (${intent.id}): "${intent.title}". Work on branch avenMAIA/i-${n}.`;
}
