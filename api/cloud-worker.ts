// I-215: delegating an intent to Claude starts its own cloud session. Live fires the Maia cloud
// worker, one Claude Code routine on Samuel's account (the anthropic_cloud environment, this
// repository, only the Maia City connector), by its API trigger, with the intent in the fire text;
// that session claims the intent and builds it to a PR. Where no worker token is set (next, tests,
// a laptop) nothing is fired. A fire has no idempotency key, so it is never retried.
import * as z from 'zod';
import { credential, egress } from './services';

/** The Maia cloud worker (https://claude.ai/code/routines/<id>); its token is the secret. */
export const WORKER_ROUTINE = 'trig_01CDpCSTw3HzbKjYNHE81kqi';
export const FIRE_URL = `https://api.anthropic.com/v1/claude_code/routines/${WORKER_ROUTINE}/fire`;

const fired = z.object({
	claude_code_session_id: z.string().min(1),
	claude_code_session_url: z.url()
});

export type Fired = { session: string; url: string };

/** Starts the cloud worker for one intent; null where this environment has no worker token. */
export async function fireWorker(intent: { id: string; name: string }): Promise<Fired | null> {
	const token = credential('claudeWorker');
	if (!token) return null;
	const res = await egress('claudeWorker', FIRE_URL, {
		method: 'POST',
		headers: {
			authorization: `Bearer ${token}`,
			'anthropic-version': '2023-06-01',
			'anthropic-beta': 'experimental-cc-routine-2026-04-01',
			'content-type': 'application/json'
		},
		body: JSON.stringify({ text: `intent: ${intent.name} (${intent.id})` })
	});
	if (!res.ok) throw new Error(`fire answered ${res.status}: ${(await res.text()).slice(0, 160)}`);
	const got = fired.parse(await res.json());
	return { session: got.claude_code_session_id, url: got.claude_code_session_url };
}
