// I-112 The opt-in jobs do something (spec brain-engine.md 7.10): dream, own hour and day's
// work are quiet hours in which avenMAIA, through her attested model, reads material from the
// shared brain and acts on it with a few brain tools, as any agent would. Every job is off until
// a person switches it on with a budget; every model call is paid for before it is made and none
// is made past the budget. Answers are acted on only when the gateway verified them.
import { getAiGateway, type AiMessage, type ToolDef } from '../ai';
import type { User } from '../identity';
import type { OpContext } from './registry';

export const JOBS = {
	maxTurns: 6,
	everyH: 20,
	material: { fading: 8, questions: 5, impacts: 5, beliefs: 10, today: 20 }
} as const;

const BRIEF: Record<string, string> = {
	dream:
		'This is a quiet hour of dreaming over the shared memory you keep with the other agents. Below is material from it: memories that are fading, questions the memory is asking, recent changes and the beliefs held. Answer the questions you can with brain_reflect, in your own words. Write what you notice in brain_journal. Write only what you would stand by; say nothing rather than guess.',
	own_hour:
		'This hour is yours. Below is some of what the shared memory holds. Write in brain_journal if you want to; leave the person a note with brain_mail only if you would say it to them in the room.',
	days_work:
		"Look back over today's memories below. Write one journal entry with brain_journal about the day's work: what moved, what is still open. Use the memories' own words where you quote them."
};

const tool = (name: string, description: string, properties: Record<string, unknown>): ToolDef => ({
	type: 'function',
	function: {
		name,
		description,
		parameters: { type: 'object', properties, required: Object.keys(properties).slice(0, 1) }
	}
});

const TOOLS: ToolDef[] = [
	tool('brain_journal', 'Write a journal entry, verbatim.', {
		text: { type: 'string' },
		mood: { type: 'string' }
	}),
	tool('brain_reflect', 'Answer a question the memory asks about target_id.', {
		target_id: { type: 'string' },
		text: { type: 'string' },
		verdict: { type: 'string' }
	}),
	tool(
		'brain_mail',
		'Leave the person a note: kind is made, noticed, worried, disagree, question or pickup.',
		{
			text: { type: 'string' },
			kind: { type: 'string' }
		}
	)
];
const OPS: Record<string, string> = {
	brain_journal: 'brain.journal',
	brain_reflect: 'brain.reflect',
	brain_mail: 'brain.mail'
};

/** What a job reads: plain rows from the brain, never anything forgotten. */
async function material(ctx: OpContext, job: string) {
	const m = JOBS.material;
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

/** Pays for one call before it is made; false when the budget has no room for it. */
const pay = async (ctx: OpContext, job: string) =>
	(
		await ctx.db.query(
			`UPDATE brain_job SET spent_cents = spent_cents + cents_per_call
			 WHERE job = $1 AND enabled AND spent_cents + cents_per_call <= spend_limit_cents
			 RETURNING job`,
			[job]
		)
	).length > 0;

/** One job's hour: material in, tool calls carried out as avenMAIA, until done or out of budget. */
async function runJob(ctx: OpContext, job: string, by: string) {
	const gateway = getAiGateway();
	if (!gateway) return;
	const { runOp } = await import('./index');
	const actor: User = {
		id: `job:${job}`,
		name: by,
		role: 'admin',
		liveRole: 'admin',
		agent: true,
		client: 'avenMAIA',
		session: `job:${job}:${new Date().toISOString().slice(0, 10)}`
	};
	const messages: AiMessage[] = [
		{ role: 'system', content: BRIEF[job] },
		{ role: 'user', content: JSON.stringify(await material(ctx, job)) }
	];
	for (let turn = 0; turn < JOBS.maxTurns; turn++) {
		if (!(await pay(ctx, job))) return;
		const answer = await gateway.chat({ messages, tools: TOOLS });
		if (!answer.verified) return;
		messages.push(answer.message);
		const calls = answer.message.tool_calls ?? [];
		if (!calls.length) return;
		for (const c of calls) {
			const op = OPS[c.function.name];
			const result = op
				? await runOp(op, JSON.parse(c.function.arguments || '{}'), actor).then(
						(r) => JSON.stringify(r ?? null),
						(e: Error) => `error: ${e.message}`
					)
				: 'error: unknown tool';
			messages.push({ role: 'tool', tool_call_id: c.id, content: result });
		}
	}
}

/**
 * Runs each job a person has switched on and that has not run for 20 hours; returns the jobs
 * that ran. A job claims its run first, so two upkeeps never run it twice.
 */
export async function runJobs(ctx: OpContext): Promise<string[]> {
	const due = await ctx.db.query<{ job: string; changed_by: string | null }>(
		`UPDATE brain_job SET last_run_at = now()
		 WHERE enabled AND spent_cents + cents_per_call <= spend_limit_cents
		   AND (last_run_at IS NULL OR last_run_at < now() - make_interval(hours => $1))
		 RETURNING job, changed_by`,
		[JOBS.everyH]
	);
	for (const j of due) await runJob(ctx, j.job, j.changed_by ?? 'the person');
	return due.map((j) => j.job).sort();
}
