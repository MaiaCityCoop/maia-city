// What avenMAIA may run (I-12, I-42, I-47): she coordinates, she does not define. Reads, ideas,
// delegation, messages and trace; archiving an idea or fixing its title and description when the
// admin asks; the whole shared brain (I-167); goals, research,
// todos, gates and moves past idea are written by the Claude sessions and external agents
// that take the work. Pure, so the rule is tested without a model or a database.

export type Call = { op: string; input?: Record<string, unknown>; fields?: string[] };

/**
 * I-171: what of a call reaches her policy and her ops: op, input and fields. each would carry
 * inputs past the checks below, so she never gets it; fields only drops data.
 */
export const herCalls = (calls: (Call & { each?: unknown })[]): Call[] =>
	calls.map(({ op, input, fields }) => ({
		op,
		...(input === undefined ? {} : { input }),
		...(Array.isArray(fields) ? { fields: fields.filter((f) => typeof f === 'string') } : {})
	}));

const MAIA_OPS = new Set([
	'intent.list',
	'intent.get',
	'intent.create',
	'intent.delegate',
	'intent.message',
	'intent.move',
	'intent.update',
	'trace.append',
	'gate.list',
	'gate.get',
	'gate.library',
	'resource.list',
	'resource.get',
	'resource.library',
	// I-169: a link pasted in her chat becomes a resource, read from its source.
	'resource.ingest',
	'dashboard.summary'
]);

/** I-167: the whole shared brain is hers; each brain op's own guards still apply to her. */
const isBrainOp = (op: string) => op.startsWith('brain.');

/** True for an intent.move to archived: the only move she may make, and only for an idea. */
export const isArchive = (c: Call) => c.op === 'intent.move' && c.input?.state === 'archived';

/** Fields she may change with intent.update (I-47): what an idea is called and says. */
const IDEA_FIELDS = new Set(['intent', 'title', 'description']);

/** True for an intent.update that only renames or redescribes. */
export const isIdeaEdit = (c: Call) =>
	c.op === 'intent.update' && Object.keys(c.input ?? {}).every((k) => IDEA_FIELDS.has(k));

/** Calls that act on an existing intent and so need it to still be an idea. */
const needsIdea = (c: Call) => isArchive(c) || isIdeaEdit(c);

/** The call's shape is hers to run; an archive or edit still needs its intent to be an idea. */
export const allowedShape = (c: Call) =>
	isBrainOp(c.op) ||
	(MAIA_OPS.has(c.op) &&
		!(c.op === 'intent.move' && !isArchive(c)) &&
		!(c.op === 'intent.update' && !isIdeaEdit(c)) &&
		!(c.op === 'intent.create' && c.input?.state !== undefined && c.input.state !== 'idea') &&
		!(c.op === 'intent.create' && (c.input?.goal || c.input?.research)));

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
		if (!needsIdea(c)) continue;
		const state = await stateOf(c.input?.intent);
		if (state !== undefined && state !== 'idea') return i;
	}
	return -1;
}

/** What she says after a refusal: she stops and names it instead of retrying (I-42). */
export const refusedReply = (op: string) =>
	`I can't run ${op}: it is not allowed for avenMAIA (not_for_avenmaia), so I stopped.${
		op.startsWith('intent.')
			? ' On an intent I may only archive ideas or change their title and description; anything past that is for an admin or the working agent.'
			: ' It is for an admin or the working agent.'
	}`;
