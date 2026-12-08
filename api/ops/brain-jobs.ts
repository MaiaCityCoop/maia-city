// I-112 The opt-in jobs (spec brain-engine.md 7.10): dreaming, an own hour and the day's work.
// They run in a dedicated Claude session, the Dreamer, never on the server: the server calls no
// model. Here it only hands that session its material, as plain rows from the shared brain, and
// says whether a person has switched the job on. The Dreamer acts through the brain ops like any
// agent, so everything it writes is signed by it and guarded like any write.
import * as z from 'zod';
import { author, sessionOf, tx, type Q } from './brain-store';
import { defineOp, OpError, type OpContext } from './registry';

/** I-123: dreaming is always on and runs only in Claude Code sessions, one at a time. */
export const DREAM = { everyHours: 4, per24h: 6, leaseMinutes: 30 } as const;
const CLAUDE_CODE = /^claude code\b/i;

/** Why a dream is not due now, or null when it is. */
async function notDue(q: Q) {
	const [r] = await q(
		`SELECT
		  EXISTS (SELECT 1 FROM brain_dream WHERE finished_at IS NULL
		          AND started_at > now() - make_interval(mins => $1)) AS leased,
		  EXISTS (SELECT 1 FROM brain_dream WHERE started_at > now() - make_interval(hours => $2)) AS recent,
		  (SELECT count(*)::int FROM brain_dream WHERE started_at > now() - interval '24 hours') AS day,
		  (SELECT max(started_at) FROM brain_dream) AS last`,
		[DREAM.leaseMinutes, DREAM.everyHours]
	);
	if (r.leased) return 'another session is dreaming';
	if (r.recent) return `dreamt less than ${DREAM.everyHours} hours ago`;
	if (Number(r.day) >= DREAM.per24h) return 'six dreams in 24 hours';
	if (!r.last) return null;
	const [n] = await q(
		`SELECT EXISTS (SELECT 1 FROM brain_memory WHERE created_at > $1)
		     OR EXISTS (SELECT 1 FROM brain_belief WHERE coalesce(last_revised, created_at) > $1)
		     OR EXISTS (SELECT 1 FROM brain_mail WHERE created_at > $1)
		     OR EXISTS (SELECT 1 FROM brain_journal WHERE created_at > $1) AS fresh`,
		[r.last]
	);
	return n.fresh ? null : 'nothing new since the last dream';
}

export const MATERIAL = { fading: 8, questions: 5, impacts: 5, beliefs: 10, today: 20 } as const;

const JOBS = ['dream', 'own_hour', 'days_work'] as const;

/** What a job reads: plain rows, never anything forgotten or let go. */
async function material(ctx: OpContext, job: string) {
	const m = MATERIAL;
	const read = (sql: string, params: unknown[] = []) => ctx.db.query(sql, params);
	if (job === 'days_work')
		return {
			today: await read(
				`SELECT id, content, impact FROM brain_memory WHERE state <> 'archived'
				 AND created_at > now() - interval '1 day' ORDER BY created_at DESC LIMIT $1`,
				[m.today]
			)
		};
	return {
		fading: await read(
			`SELECT id, content, impact FROM brain_memory WHERE state = 'active' AND NOT standing
			 ORDER BY accessibility LIMIT $1`,
			[m.fading]
		),
		questions: await read(
			`SELECT s.target_id, s.kind, s.prompt, left(coalesce(m.content, b.content), 300) AS about
			 FROM brain_question s LEFT JOIN brain_memory m ON m.id = s.target_id AND m.state <> 'archived'
			 LEFT JOIN brain_belief b ON b.id = s.target_id AND b.status = 'active'
			 WHERE s.answered_at IS NULL AND coalesce(m.id, b.id) IS NOT NULL
			 ORDER BY s.created_at LIMIT $1`,
			[m.questions]
		),
		changes: await read(
			`SELECT id, impact FROM brain_memory WHERE state <> 'archived' AND impact <> ''
			 ORDER BY created_at DESC LIMIT $1`,
			[m.impacts]
		),
		beliefs: await read(
			`SELECT id, content, confidence FROM brain_belief WHERE status = 'active'
			 ORDER BY confidence DESC LIMIT $1`,
			[m.beliefs]
		)
	};
}

export const brainJobOps = [
	defineOp({
		name: 'brain.dream_material',
		kind: 'query',
		role: 'admin',
		mcp: true,
		description:
			"For the Dreamer, the dedicated Claude session that dreams and keeps quiet hours: the material of one opt-in job (dream, own_hour or days_work) as plain rows from the shared brain, and whether a person has switched it on. dream and own_hour: fading memories, open questions, recent impacts and beliefs; days_work: today's memories. Answer questions with brain.reflect and write with brain.journal or brain.mail. Reads only; the server calls no model. Returns { job, enabled, material }.",
		input: z.object({ job: z.enum(JOBS) }),
		run: async (ctx, i) => {
			const [row] = await ctx.db.query<{ enabled: boolean }>(
				'SELECT enabled FROM brain_job WHERE job = $1',
				[i.job]
			);
			// I-123: dreaming is always on; the other two are a person's switch.
			const enabled = i.job === 'dream' || (row?.enabled ?? false);
			return { job: i.job, enabled, material: await material(ctx, i.job) };
		}
	}),
	defineOp({
		name: 'brain.dream_claim',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			'Dreaming is always on (I-123). The maia mod asks this after a turn in a Claude Code session: it takes a due dream for the session, one session at a time (a 30-minute lease), at most every 4 hours, at most 6 in 24 hours, and only when something new came in since the last dream. Only a Claude Code session may: any other agent or a person is refused (claude_code_only). Returns { due: true, dream, material } (dream with brain.reflect and brain.journal, then brain.dream_done) or { due: false, reason }.',
		input: z.object({ session: z.string().min(1).max(256).optional() }),
		run: async (ctx, i) => {
			if (!ctx.user.agent || !CLAUDE_CODE.test(ctx.user.client ?? ''))
				throw new OpError(403, 'claude_code_only');
			const session = sessionOf(ctx, i.session);
			const taken = await tx(ctx, async (q) => {
				await q(`SELECT pg_advisory_xact_lock(hashtext('brain_dream'))`);
				const reason = await notDue(q);
				if (reason) return { due: false as const, reason };
				const who = author(ctx);
				const [row] = await q<{ id: string }>(
					`INSERT INTO brain_dream (session, agent, person) VALUES ($1, $2, $3) RETURNING id`,
					[session, who.agent, who.person]
				);
				return { due: true as const, dream: row.id };
			});
			if (!taken.due) return taken;
			return { ...taken, material: await material(ctx, 'dream') };
		}
	}),
	defineOp({
		name: 'brain.dream_done',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			'End a dream this Claude Code session took with brain.dream_claim, so the lease frees and the 4-hour wait starts (I-123).',
		input: z.object({ dream: z.string().uuid() }),
		run: async (ctx, i) => {
			if (!ctx.user.agent || !CLAUDE_CODE.test(ctx.user.client ?? ''))
				throw new OpError(403, 'claude_code_only');
			const [row] = await ctx.db.query<{ id: string }>(
				`UPDATE brain_dream SET finished_at = now() WHERE id = $1 AND finished_at IS NULL RETURNING id`,
				[i.dream]
			);
			if (!row) throw new OpError(404, 'not_found');
			return { dream: row.id };
		}
	})
];
