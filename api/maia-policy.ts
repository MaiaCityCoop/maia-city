// What avenMAIA may run (I-12, I-42): she coordinates, she does not define. Reads, ideas,
// delegation, messages and trace, and archiving an idea when the admin asks; goals, research,
// todos, gates and moves past idea are written by the Claude sessions and external agents
// that take the work. Pure, so the rule is tested without a model or a database.

export type Call = { op: string; input?: Record<string, unknown> };

const MAIA_OPS = new Set([
	'intent.list',
	'intent.get',
	'intent.create',
	'intent.delegate',
	'intent.message',
	'intent.move',
	'trace.append',
	'gate.list',
	'gate.get',
	'gate.library',
	'resource.list',
	'resource.get',
	'resource.library',
	'dashboard.summary'
]);

/** True for an intent.move to archived: the only move she may make, and only for an idea. */
export const isArchive = (c: Call) => c.op === 'intent.move' && c.input?.state === 'archived';

/** The call's shape is hers to run; an archive still needs its intent to be an idea. */
export const allowedShape = (c: Call) =>
	MAIA_OPS.has(c.op) &&
	!(c.op === 'intent.move' && !isArchive(c)) &&
	!(c.op === 'intent.create' && c.input?.state !== undefined && c.input.state !== 'idea') &&
	!(c.op === 'intent.create' && (c.input?.goal || c.input?.research));

/**
 * Index of the first call she may not run, or -1. stateOf looks up an intent's state (undefined
 * when it does not exist, which the op itself then reports).
 */
export async function firstRefused(
	calls: Call[],
	stateOf: (intent: unknown) => Promise<string | undefined>
) {
	for (const [i, c] of calls.entries()) {
		if (!allowedShape(c)) return i;
		if (!isArchive(c)) continue;
		const state = await stateOf(c.input?.intent);
		if (state !== undefined && state !== 'idea') return i;
	}
	return -1;
}

/** What she says after a refusal: she stops and names it instead of retrying (I-42). */
export const refusedReply = (op: string) =>
	`I can't run ${op}: it is not allowed for avenMAIA (not_for_avenmaia), so I stopped. I may only archive intents that are still ideas; anything past that is for an admin or the working agent.`;
