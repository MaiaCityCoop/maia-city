// I-97 Brain 1: the brain's upkeep and its continuity: decay on the lived clock, beliefs moved only
// by a verdict, handoffs, journal and mail. Every word stored here arrived in an op's input.
import * as z from 'zod';
import { author, id, live, project, session, sessionOf, text, tx } from './brain-store';
import { upkeep } from './brain-upkeep';
import { defineOp, OpError } from './registry';

export const brainLifeOps = [
	defineOp({
		name: 'brain.maintain',
		kind: 'mutation',
		description:
			'One shallow maintenance cycle now, the same as brain.upkeep with depth shallow and under its lock (so two never apply the same decay window twice): decay on the lived clock (below 0.05 accessibility a memory goes dormant, below 0.01 it fades), linking by shared words and lessons from faded agent memories. Standing memories never fade. Writes no words of its own and moves no beliefs; does not count as a lived day. Returns its stats.',
		input: z.object({}),
		run: (ctx) => upkeep(ctx, 'shallow')
	}),
	defineOp({
		name: 'brain.believe',
		kind: 'mutation',
		description:
			'Move a belief by an explicit verdict; words alone never move one. With content and verdict hold: form a new belief at 0.4 (rests_on: the memory it rests on). With belief (its id): hold raises it by 0.05 (at most 0.99), retire sets it to 0 and keeps it, decline and not_now change nothing. Every change is kept in its revisions with the reason. Returns { belief, confidence }.',
		input: z.object({
			belief: id.optional(),
			content: text(16_384).optional(),
			verdict: z.enum(['hold', 'decline', 'retire', 'not_now']),
			rests_on: id.optional(),
			reason: z.string().max(16_384).default('')
		}),
		run: async (ctx, i) => {
			await live(ctx);
			const who = author(ctx);
			if (!i.belief) {
				if (!i.content) throw new OpError(400, 'bad_input: content or belief');
				if (i.verdict !== 'hold') return { belief: null, confidence: null };
				const [b] = await ctx.db.query<{ id: string }>(
					`INSERT INTO brain_belief (content, confidence, rests_on, agent, person)
					 VALUES ($1, 0.4, $2, $3, $4) RETURNING id`,
					[i.content, i.rests_on ?? null, who.agent, who.person]
				);
				return { belief: b.id, confidence: 0.4 };
			}
			const belief = i.belief;
			// I-244: read and write the confidence in one transaction, the row locked, so two verdicts
			// at once both count.
			return tx(ctx, async (q) => {
				const [b] = await q<{ confidence: number; status: string }>(
					'SELECT confidence, status FROM brain_belief WHERE id = $1 FOR UPDATE',
					[belief]
				);
				if (!b) throw new OpError(404, 'not_found');
				if (b.status === 'retired') throw new OpError(400, 'bad_input: retired');
				if (i.verdict === 'decline' || i.verdict === 'not_now')
					return { belief, confidence: b.confidence };
				const to =
					i.verdict === 'retire' ? 0 : Math.round(Math.min(0.99, b.confidence + 0.05) * 1e4) / 1e4;
				const revision = {
					at: new Date().toISOString(),
					from: b.confidence,
					to,
					verdict: i.verdict
				};
				await q(
					`UPDATE brain_belief SET confidence = $2, status = $3, last_revised = now(),
					 last_challenged = now(), revisions = revisions || $4::jsonb WHERE id = $1`,
					[
						belief,
						to,
						i.verdict === 'retire' ? 'retired' : 'active',
						JSON.stringify([{ ...revision, reason: i.reason, ...who }])
					]
				);
				return { belief, confidence: to };
			});
		}
	}),
	defineOp({
		name: 'brain.handoff',
		kind: 'mutation',
		description:
			"Leave a handoff for whoever picks the project up next: exact prose, kept as written. One active per project and session (a new one supersedes this session's last); at most 8 active per project, the oldest retired. Returns { handoff }.",
		input: z.object({ project, text: text(16_384), session }),
		run: async (ctx, i) => {
			await live(ctx);
			const who = author(ctx);
			return tx(ctx, async (q) => {
				await q('SELECT pg_advisory_xact_lock(hashtext($1))', [`brain_handoff:${i.project}`]);
				const s = sessionOf(ctx, i.session);
				await q(
					`UPDATE brain_handoff SET status = 'superseded'
					 WHERE project = $1 AND session = $2 AND status = 'active'`,
					[i.project, s]
				);
				const [h] = await q<{ id: string }>(
					`INSERT INTO brain_handoff (project, session, text, agent, person)
					 VALUES ($1, $2, $3, $4, $5) RETURNING id`,
					[i.project, s, i.text, who.agent, who.person]
				);
				await q(
					`UPDATE brain_handoff SET status = 'retired' WHERE id IN (
					   SELECT id FROM brain_handoff WHERE project = $1 AND status = 'active'
					   ORDER BY seq DESC OFFSET 8)`,
					[i.project]
				);
				return { handoff: h.id };
			});
		}
	}),
	defineOp({
		name: 'brain.journal',
		kind: 'mutation',
		description: 'Write a journal entry: verbatim, never changed by any pass. Returns { journal }.',
		input: z.object({ text: text(16_384), mood: z.string().max(200).default(''), session }),
		run: async (ctx, i) => {
			await live(ctx);
			const who = author(ctx);
			const [j] = await ctx.db.query<{ id: string }>(
				`INSERT INTO brain_journal (text, mood, session, agent, person, model)
				 VALUES ($1, $2, $3, $4, $5, (SELECT model FROM brain_session WHERE session = $3))
				 RETURNING id`,
				[i.text, i.mood, sessionOf(ctx, i.session), who.agent, who.person]
			);
			return { journal: j.id };
		}
	}),
	defineOp({
		name: 'brain.mail',
		kind: 'mutation',
		description:
			"Leave a note between the agents and the person, verbatim. An agent's note has a kind (made, noticed, worried, disagree, question, pickup); a person's has none. Nobody writes as someone else: the author comes from the token. Returns { mail }.",
		input: z.object({
			kind: z.enum(['made', 'noticed', 'worried', 'disagree', 'question', 'pickup']).optional(),
			text: text(8_192),
			in_reply_to: id.optional(),
			session
		}),
		run: async (ctx, i) => {
			await live(ctx);
			const who = author(ctx);
			const by = ctx.user.agent ? 'agent' : 'person';
			if (by === 'agent' && !i.kind) throw new OpError(400, 'bad_input: kind');
			const [m] = await ctx.db.query<{ id: string }>(
				`INSERT INTO brain_mail (kind, text, author, in_reply_to, session, agent, person)
				 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
				[
					by === 'agent' ? i.kind : '',
					i.text,
					by,
					i.in_reply_to ?? null,
					sessionOf(ctx, i.session),
					who.agent,
					who.person
				]
			);
			return { mail: m.id };
		}
	})
];
