// I-112 The opt-in jobs (spec brain-engine.md 7.10): dreaming, an own hour and the day's work.
// They run in a dedicated Claude session, the Dreamer, never on the server: the server calls no
// model. Here it only hands that session its material, as plain rows from the shared brain, and
// says whether a person has switched the job on. The Dreamer acts through the brain ops like any
// agent, so everything it writes is signed by it and guarded like any write.
import * as z from 'zod';
import { defineOp, type OpContext } from './registry';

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
			return { job: i.job, enabled: row?.enabled ?? false, material: await material(ctx, i.job) };
		}
	})
];
