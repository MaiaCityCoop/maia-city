// Calling live's /ci ops from a workflow job with its GitHub OIDC token. Shared by the gate runner
// and CI's report job (I-68). No package imports: the report job never runs `bun install`.
import { OpCallError } from './state-sync';

export const LIVE =
	process.env.MAIA_GATE_API ??
	'https://br-silent-hall-bh3dqkli-api.compute.c-10.eu-central-1.aws.neon.tech';

/** A GitHub Actions OIDC token for live (audience maia.city). */
export async function oidcToken(): Promise<string> {
	const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
	const bearer = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
	if (!url || !bearer) throw new Error('No OIDC token: the job needs permissions id-token: write');
	const res = await fetch(`${url}&audience=maia.city`, {
		headers: { authorization: `Bearer ${bearer}` }
	});
	if (!res.ok) throw new Error(`OIDC token request failed: ${res.status}`);
	return ((await res.json()) as { value: string }).value;
}

/** Runs one CI op on live; throws OpCallError with live's error code. */
export async function call<T>(token: string, op: string, input: object): Promise<T> {
	const res = await fetch(`${LIVE}/ci/${op}`, {
		method: 'POST',
		headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
		body: JSON.stringify(input)
	});
	const body = (await res.json().catch(() => ({}))) as T & { error?: string };
	if (!res.ok) throw new OpCallError(op, res.status, body.error ?? '');
	return body;
}
