// I-112 What the brain could not do before: take a handoff down, correct a belief, and find
// handoffs and journal entries by their words (spec brain-engine.md 5.7 and 8).
import * as z from 'zod';
import { searchWords } from '../brain/laws';
import { author, id, live, text, tx, type Q } from './brain-store';
import { defineOp, OpError } from './registry';

/** Handoff rows a recall of this many rows shows: 0 of 1, 1 up to 4, 2 up to 10, then a tenth. */
export const handoffShare = (rows: number) =>
	rows <= 1 ? 0 : rows <= 4 ? 1 : rows <= 10 ? 2 : Math.max(3, Math.ceil(rows / 10));

/**
 * Handoffs (every one but a removed one) and journal entries that share the query's words, best
 * first. Read only: nothing is reinforced, they never fade.
 */
export async function continuity(q: Q, query: string, rows: number) {
	const words = searchWords(query);
	if (!words.length) return { handoffs: [], journal: [] };
	const tsq = words.join(' | ');
	const handoffs = await q(
		`SELECT id, text, project, session, status, agent, person, created_at,
		   ts_rank(to_tsvector('simple', text), to_tsquery('simple', $1)) AS rank
		 FROM brain_handoff WHERE status <> 'removed'
		   AND to_tsvector('simple', text) @@ to_tsquery('simple', $1)
		 ORDER BY rank DESC, seq DESC LIMIT $2`,
		[tsq, handoffShare(rows) || 1]
	);
	const journal = await q(
		`SELECT id, text, mood, agent, person, created_at,
		   ts_rank(to_tsvector('simple', text), to_tsquery('simple', $1)) AS rank
		 FROM brain_journal WHERE to_tsvector('simple', text) @@ to_tsquery('simple', $1)
		 ORDER BY rank DESC, seq DESC LIMIT 3`,
		[tsq]
	);
	return { handoffs, journal };
}

export const brainEditOps = [
	defineOp({
		name: 'brain.handoff_remove',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			'Take a handoff down by its id: it no longer wakes anyone and recall no longer finds it. The row stays, marked removed. Returns { handoff, removed }.',
		input: z.object({ id }),
		run: async (ctx, i) => {
			await live(ctx);
			const [h] = await ctx.db.query<{ id: string }>(
				`UPDATE brain_handoff SET status = 'removed' WHERE id = $1 AND status <> 'removed'
				 RETURNING id`,
				[i.id]
			);
			if (!h) throw new OpError(404, 'not_found');
			return { handoff: h.id, removed: true };
		}
	}),
	defineOp({
		name: 'brain.belief_correct',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			"Correct a belief by its id with new words: a new belief forms at 0.4 in those words (resting on the same memory), and the old one is retired, kept, and names its successor. The old belief's revisions record why. Returns { belief, replaces }.",
		input: z.object({
			belief: id,
			content: text(16_384),
			reason: z.string().max(16_384).default('')
		}),
		run: async (ctx, i) => {
			await live(ctx);
			const who = author(ctx);
			return tx(ctx, async (q) => {
				const [old] = await q<{ confidence: number; rests_on: string | null }>(
					`SELECT confidence, rests_on FROM brain_belief WHERE id = $1 AND status = 'active'
					 FOR UPDATE`,
					[i.belief]
				);
				if (!old) throw new OpError(404, 'not_found');
				const [b] = await q<{ id: string }>(
					`INSERT INTO brain_belief (content, confidence, rests_on, agent, person)
					 VALUES ($1, 0.4, $2, $3, $4) RETURNING id`,
					[i.content, old.rests_on, who.agent, who.person]
				);
				const revision = {
					at: new Date().toISOString(),
					from: old.confidence,
					to: old.confidence,
					verdict: 'corrected',
					reason: i.reason,
					...who
				};
				await q(
					`UPDATE brain_belief SET status = 'retired', superseded_by = $2, last_revised = now(),
					 revisions = revisions || $3::jsonb WHERE id = $1`,
					[i.belief, b.id, JSON.stringify([revision])]
				);
				return { belief: b.id, replaces: i.belief };
			});
		}
	})
];
