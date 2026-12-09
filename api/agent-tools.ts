// The two tools every agent gets, in one place: the MCP serves them to outside agents and
// avenMAIA (api/ai.ts) calls them in-process. Both run as the given user, through runOp.
import { config } from './config';
import type { User } from './identity';
import { catalog, OpError, runOp } from './ops';

export const SEARCH_DESCRIPTION = (user: User) =>
	`Find the queries and mutations available in the "${config.env}" environment. Returns each operation's name, kind, required role and JSON input schema. You are ${user.name} with role "${user.role}" here.`;
export const EXECUTE_DESCRIPTION =
	'Run operations from `search`, in order. Stops at the first error and reports it; earlier calls stay applied. Mutations return { id, txid }.';

export type OpCall = { op: string; input?: Record<string, unknown> };
export type OpResult =
	{ op: string; ok: true; result: unknown } | { op: string; ok: false; error: string };

export function searchOps(user: User, query?: string) {
	return {
		env: config.env,
		you: { name: user.name, role: user.role },
		operations: catalog(query, user)
	};
}

/** Runs the calls in order and stops at the first error, which it reports. */
export async function executeOps(user: User, calls: OpCall[]) {
	const results: OpResult[] = [];
	for (const [i, call] of calls.entries()) {
		try {
			results.push({ op: call.op, ok: true, result: await runOp(call.op, call.input ?? {}, user) });
		} catch (e) {
			if (!(e instanceof OpError)) console.error(e);
			results.push({ op: call.op, ok: false, error: e instanceof OpError ? e.code : 'internal' });
			return { results, stoppedAt: i };
		}
	}
	return { results };
}
