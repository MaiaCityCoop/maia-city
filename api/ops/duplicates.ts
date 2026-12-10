// I-86: duplicates are discovered, never merged. Identity is always the UUID; a content hash
// (a gate's def_hash, an intent's normalized title) only tells the author that a twin exists,
// so they can reuse it instead of adding a second one.
import * as z from 'zod';
import { defineOp, type OpContext } from './registry';
import { IS_OPEN } from '../intent-lifecycle';
import { offsetOf, paged, PAGING } from './page';

type Twin = { id: string; name: string; title: string; state: string };

/** An intent title reduced to its words, so case, spacing and punctuation do not hide a twin. */
const TITLE_KEY = `trim(regexp_replace(lower(title), '[^a-z0-9]+', ' ', 'g'))`;

/** Other gates with a version identical to this definition. */
export function gateTwins(ctx: OpContext, gate: string, def_hash: string) {
	return ctx.db
		.query<Twin>(
			`SELECT DISTINCT g.id, 'G-' || g.seq AS name, g.title, g.state, g.seq
		 FROM gate_def d JOIN gate g ON g.id = d.gate_id
		 WHERE d.def_hash = $2 AND g.id <> $1 ORDER BY g.seq`,
			[gate, def_hash]
		)
		.then((rows) => rows.map(({ id, name, title, state }) => ({ id, name, title, state })));
}

/** Other open intents whose title is the same once case, spacing and punctuation are set aside. */
export function intentTwins(ctx: OpContext, intent: string, title: string) {
	return ctx.db.query<Twin>(
		`SELECT id, 'I-' || seq AS name, title, state FROM intent
		 WHERE id <> $1 AND ${IS_OPEN('state')}
		   AND ${TITLE_KEY} = trim(regexp_replace(lower($2), '[^a-z0-9]+', ' ', 'g'))
		 ORDER BY seq`,
		[intent, title]
	);
}

export const duplicateOps = [
	defineOp({
		name: 'duplicates.list',
		kind: 'query',
		description:
			'Twins to reuse, never merged (I-86): gates whose current versions are identical (same def_hash), and open intents whose titles are the same once case, spacing and punctuation are set aside. Each stays its own UUID; this only says where one could reuse the other.' +
			PAGING(50),
		input: z.object(paged(50, 200)),
		run: async (ctx, i) => {
			const gates = await ctx.db.query<{ def_hash: string; gates: Twin[] }>(
				`SELECT g.def_hash,
				        json_agg(json_build_object('id', g.id, 'name', 'G-' || g.seq, 'title', g.title, 'state', g.state)
				                 ORDER BY g.seq) AS gates
				 FROM gate g WHERE g.def_hash IS NOT NULL AND g.state <> 'retired'
				 GROUP BY g.def_hash HAVING count(*) > 1 ORDER BY min(g.seq) LIMIT $1 OFFSET $2`,
				[i.limit, offsetOf(i.cursor)]
			);
			const intents = await ctx.db.query<{ key: string; intents: Twin[] }>(
				`SELECT ${TITLE_KEY} AS key,
				        json_agg(json_build_object('id', id, 'name', 'I-' || seq, 'title', title, 'state', state)
				                 ORDER BY seq) AS intents
				 FROM intent WHERE ${IS_OPEN('state')}
				 GROUP BY ${TITLE_KEY} HAVING count(*) > 1 ORDER BY min(seq) LIMIT $1 OFFSET $2`,
				[i.limit, offsetOf(i.cursor)]
			);
			return { gates, intents };
		}
	})
];
