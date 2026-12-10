// I-250, I-285: live starts every cloud worker itself, and nothing else does. The worker is a Claude
// Code scheduled task; its run API takes a text, and the task's instructions (cloud/worker.md) read
// it: a start names the intent and its branch avenMAIA/i-<n>; a wake names the intent, its PR and
// why it needs its worker. The task's token is a registry secret; without it (every environment
// but live, tests) no worker starts, and the intent says so.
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

/** I-285: the text that wakes an intent's worker for its PR, and why it needs it (api/stall.ts). */
export function wakeText(intent: { id: string; name: string }, pr: number, why: string) {
	return `Wake intent ${intent.name} (${intent.id}): PR #${pr} needs its worker: ${why}.`;
}
