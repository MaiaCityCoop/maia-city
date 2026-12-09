// The two tools every agent gets, in one place: the MCP serves them to outside agents and
// avenMAIA (api/ai.ts) calls them in-process. Both run as the given user, through runOp.
// I-171: every call takes two standard read options, for every query op: each (one query per
// item, in one call) and fields (only the named paths). No op needs its own batch or projection.
import { config } from './config';
import type { User } from './identity';
import { catalog, kindFor, OpError, runOp } from './ops';
import { log } from './log';

export const SEARCH_DESCRIPTION = (user: User) =>
	`Find the queries and mutations available in the "${config.env}" environment. Returns the operations you may run: each one's name, kind and JSON input schema. You are ${user.name} with role "${user.role}" here.`;
export const EXECUTE_DESCRIPTION =
	'Run operations from `search`, in order. Stops at the first error and reports it; earlier calls stay applied. Mutations return { id, txid }. Any call may give fields (paths to keep, such as "trace.title"; arrays are walked through). A query may give each (inputs merged over input, at most 200): it runs once per item and answers a list in order, with { error } in the slot of an item that failed.';

/** The most items one call's each may run. */
export const EACH_MAX = 200;
/** How many of them run at once. */
const EACH_AT_ONCE = 8;

export type OpCall = {
	op: string;
	input?: Record<string, unknown>;
	each?: Record<string, unknown>[];
	fields?: string[];
};
export type OpResult =
	{ op: string; ok: true; result: unknown } | { op: string; ok: false; error: string };

export function searchOps(user: User, query?: string) {
	return {
		env: config.env,
		you: { name: user.name, role: user.role },
		operations: catalog(query, user)
	};
}

/** Keeps only the named paths ("trace.title"); a list keeps them in each of its items. */
export function pick(value: unknown, fields: string[]): unknown {
	if (Array.isArray(value)) return value.map((v) => pick(v, fields));
	if (!value || typeof value !== 'object') return value;
	const wanted = new Map<string, string[]>();
	for (const path of fields) {
		const [head, ...rest] = path.split('.');
		wanted.set(head, [...(wanted.get(head) ?? []), rest.join('.')]);
	}
	const from = value as Record<string, unknown>;
	const out: Record<string, unknown> = {};
	for (const [head, rests] of wanted) {
		if (!(head in from)) continue;
		out[head] = rests.includes('') ? from[head] : pick(from[head], rests);
	}
	return out;
}

const codeOf = (e: unknown) => {
	if (!(e instanceof OpError)) log('error', 'agent_tool.failed', { error: e });
	return e instanceof OpError ? e.code : 'internal';
};

/** Runs fn over items, at most `limit` at once, and answers in their order. */
async function inOrder<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) {
	const out: R[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await fn(items[i]);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return out;
}

async function runCall(user: User, call: OpCall) {
	// One check for every caller (the MCP's schema, avenMAIA's model output): a model may send junk.
	const fields = Array.isArray(call.fields) ? call.fields.filter((f) => typeof f === 'string') : [];
	const shape = (r: unknown) => (fields.length ? pick(r, fields) : r);
	if (call.each === undefined) return shape(await runOp(call.op, call.input ?? {}, user));
	if (!Array.isArray(call.each) || !call.each.every((i) => i && typeof i === 'object'))
		throw new OpError(400, 'bad_input: each is a list of inputs');
	if (kindFor(call.op, user) !== 'query') throw new OpError(400, 'each_is_for_queries');
	if (call.each.length > EACH_MAX) throw new OpError(400, 'each_too_long');
	return inOrder(call.each, EACH_AT_ONCE, (item) =>
		runOp(call.op, { ...call.input, ...item }, user).then(shape, (e) => ({ error: codeOf(e) }))
	);
}

/** Runs the calls in order and stops at the first error, which it reports. */
export async function executeOps(user: User, calls: OpCall[]) {
	const results: OpResult[] = [];
	for (const [i, call] of calls.entries()) {
		try {
			results.push({ op: call.op, ok: true, result: await runCall(user, call) });
		} catch (e) {
			results.push({ op: call.op, ok: false, error: codeOf(e) });
			return { results, stoppedAt: i };
		}
	}
	return { results };
}
