// I-275: one read of the one trace. A subject's timeline (an actor instance by kind:key; an intent,
// post or any entity by its id, with the records about it) or a whole round trip by its correlation
// id, oldest first, filterable by kind. The flow view (I-263) and the watcher (I-271) read it.
import * as z from 'zod';
import { intentId, TRACE_COLUMNS } from './intents';
import { defineOp, OpError, type OpContext } from './registry';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A subject as the trace names it, and the entity id its about links point at, if any. */
async function subjectOf(ctx: OpContext, subject: string) {
	const intent = /^I-\d+$/.exec(subject);
	if (intent) {
		const id = await intentId(ctx, subject);
		return { name: `intent:${id}`, about: id };
	}
	const key = subject.slice(subject.indexOf(':') + 1);
	if (UUID.test(subject)) return { name: subject, about: subject };
	return { name: subject, about: UUID.test(key) ? key : null };
}

export async function traceOf(
	ctx: OpContext,
	i: { subject?: string; correlation?: string; kinds?: string[]; limit: number }
) {
	if (!i.subject === !i.correlation)
		throw new OpError(400, 'bad_input: give exactly one of subject and correlation');
	const s = i.subject ? await subjectOf(ctx, i.subject) : null;
	const records = await ctx.db.query(
		`SELECT * FROM (
		   SELECT ${TRACE_COLUMNS}, t.seq FROM trace t
		   WHERE (($1::text IS NOT NULL AND (t.subject = $1 OR t.id IN
		           (SELECT from_id FROM ref WHERE to_id = $2::uuid AND rel = 'about')))
		       OR ($3::uuid IS NOT NULL AND t.correlation = $3::uuid))
		     AND ($4::text[] IS NULL OR t.kind = ANY($4::text[]))
		   ORDER BY t.seq DESC LIMIT $5) r
		 ORDER BY r.seq`,
		[s?.name ?? null, s?.about ?? null, i.correlation ?? null, i.kinds ?? null, i.limit]
	);
	return {
		subject: s?.name ?? null,
		correlation: i.correlation ?? null,
		records: records.map(({ seq: _seq, ...r }) => r)
	};
}

export const traceOps = [
	defineOp({
		name: 'trace.of',
		kind: 'query',
		description:
			"One subject's timeline or one round trip, from the one trace (I-275), oldest first: actor steps (kind step: data holds the actor kind and key, message type, from and to state, effects, sent, outcome, error, ms, attempt, caused_by), checkpoints, state moves and verdicts. Give subject (an actor instance as kind:key, such as intent:<id>; an intent as I-<n>; or any entity's id) or correlation (a round trip's root message id, as each record's correlation says). kinds filters; limit keeps the newest that many (default 200).",
		input: z.object({
			subject: z.string().min(1).max(320).optional(),
			correlation: z.uuid().optional(),
			kinds: z.array(z.string().min(1).max(20)).max(10).optional(),
			limit: z.number().int().min(1).max(1000).default(200)
		}),
		run: (ctx, i) => traceOf(ctx, i)
	})
];
