// I-99: the brain as agents meet it. The store's ops (brain.ts) stay the one set; here each gets
// the source's wording first, a signature, the secret refusal and the write limit, and the few
// operations the store does not have are added.
import * as z from 'zod';
import { holdsSecret } from '../brain/secrets';
import { WORDING } from '../brain/wording';
import { config } from '../config';
import { brainOps } from './brain';
import { answer } from './brain-ask';
import { brainEditOps } from './brain-edit';
import { brainLifeOps } from './brain-life';
import { author, current, mayChange, sessionOf, tx } from './brain-store';
import { wakeFor, wakeOps } from './brain-wake';
import { defineOp, OpError, type Op, type OpContext } from './registry';

const WRITES_PER_MINUTE = 60;
const stored = [...brainOps, ...brainLifeOps, ...brainEditOps] as Op[];
const store = new Map(stored.map((op) => [op.name, op]));
const run = (name: string, ctx: OpContext, input: object) => {
	const op = store.get(name)!;
	return op.run(ctx, op.input.parse(input));
};

async function sign(ctx: OpContext, session: string, model: string, name = '') {
	const who = author(ctx);
	await ctx.db.query(
		`INSERT INTO brain_session (session, model, name, agent, person) VALUES ($1, $2, $3, $4, $5)
		 ON CONFLICT (session) DO UPDATE SET model = $2, updated_at = now(),
		   name = coalesce(nullif($3, ''), brain_session.name)`,
		[session, model, name, who.agent, who.person]
	);
}

async function limit(ctx: OpContext) {
	const [{ n }] = await ctx.db.query<{ n: number }>(
		`INSERT INTO brain_rate (account, minute) VALUES ($1, date_trunc('minute', now()))
		 ON CONFLICT (account, minute) DO UPDATE SET n = brain_rate.n + 1 RETURNING n`,
		[ctx.user.id]
	);
	if (n > WRITES_PER_MINUTE) throw new OpError(403, 'rate_limited');
}

type Written = { signed_as?: string; session?: string };

/** Every write: no secrets, counted, and signed when the writer names its model. */
function guarded(op: Op): Op {
	if (op.kind !== 'mutation') return op;
	const input = (op.input as z.ZodObject).extend({
		signed_as: z.string().max(256).optional(),
		session: z.string().min(1).max(256).optional()
	});
	return {
		...op,
		input,
		run: async (ctx, i) => {
			if (holdsSecret(i)) throw new OpError(400, 'secret_refused');
			await limit(ctx);
			const { signed_as, session } = i as Written;
			if (signed_as) await sign(ctx, sessionOf(ctx, session), signed_as);
			return op.run(ctx, i);
		}
	};
}

const journal = store.get('brain.journal')!;
/** With no text the journal is read back, as the wording says. */
const journalOp: Op = {
	...journal,
	input: (journal.input as z.ZodObject).extend({ text: z.string().max(16_384).default('') }),
	run: async (ctx, i) => {
		if ((i as { text: string }).text.trim()) return journal.run(ctx, i);
		const entries = await ctx.db.query(
			`SELECT id, text, mood, created_at AS at, agent, person, model
			 FROM brain_journal ORDER BY seq DESC LIMIT 5`
		);
		return { entries };
	}
};

const BELIEF = ['hold', 'decline', 'retire', 'not_now'];
const MEMORY = ['', 'answer', 'skip', 'still_true', 'changed', 'no_longer_true', 'unsure'];

/** An agent's reflection is kept word for word, whatever its verdict (I-111, B8). */
async function keep(
	ctx: OpContext,
	target: string,
	verdict: string,
	text: string,
	session?: string
) {
	const who = author(ctx);
	await ctx.db.query(
		`INSERT INTO brain_reflection (target_id, verdict, text, session, agent, person)
		 VALUES ($1, $2, $3, $4, $5, $6)`,
		[target, verdict, text, sessionOf(ctx, session), who.agent, who.person]
	);
}

/** Archived, never deleted: out of recall and the briefing, still read by its id. */
const letGo = (ctx: OpContext, id: string) =>
	tx(ctx, async (q) => {
		const m = await current(q, id);
		mayChange(ctx, m);
		await q(
			`UPDATE brain_memory SET state = 'archived', archive_reason = 'let_go', standing = false,
			 archived_at = now() WHERE id = $1`,
			[m.id]
		);
		return { memory: m.id, changed: true };
	});

async function reflectOnMemory(ctx: OpContext, id: string, text: string, verdict: string) {
	const who = author(ctx);
	// I-112: the words are kept on the question whatever the verdict.
	const kept = (v: string) => tx(ctx, (q) => answer(q, id, v, text, who));
	if (verdict === 'still_true') {
		await kept(verdict);
		return run('brain.get', ctx, { id });
	}
	if (verdict === 'no_longer_true') {
		// Let go, not forgotten (I-110): what it taught stays; the words are kept on the question.
		await kept(verdict);
		return letGo(ctx, id);
	}
	if (verdict !== '' && verdict !== 'answer') {
		await kept(verdict);
		const hint = verdict === 'changed' ? 'Correct it with brain.correct.' : undefined;
		return { changed: false, ...(hint ? { hint } : {}) };
	}
	const by = ctx.user.agent ? 'agent' : 'person';
	const memory = await tx(ctx, async (q) => {
		const m = await current(q, id);
		mayChange(ctx, m);
		await q(
			`INSERT INTO brain_version (memory_id, num, content, impact, reason, agent, person)
			 SELECT $1, 1 + coalesce(max(num), 0), $2, $3, 'reflection', $4, $5
			 FROM brain_version WHERE memory_id = $1`,
			[m.id, m.content, m.impact, who.agent, who.person]
		);
		await q('UPDATE brain_memory SET impact = $2, impact_source = $3 WHERE id = $1', [
			m.id,
			text,
			by
		]);
		await answer(q, m.id, 'answer', text, who);
		return m.id;
	});
	return { memory, changed: true };
}

const added = [
	defineOp({
		name: 'brain.context',
		kind: 'query',
		role: 'admin',
		mcp: true,
		description: '',
		input: z.object({
			query: z.string().max(4096).default(''),
			max_results: z.number().int().min(1).max(20).default(5),
			project: z.string().min(1).max(200).optional(),
			session: z.string().min(1).max(256).optional()
		}),
		run: async (ctx, i) => {
			const wake = await wakeFor(ctx, sessionOf(ctx, i.session), i.project ?? null);
			if (!i.query.trim()) return wake;
			const found = await run('brain.recall', ctx, {
				query: i.query,
				limit: i.max_results,
				session: i.session
			});
			return { ...wake, matches: (found as { items: unknown[] }).items };
		}
	}),
	defineOp({
		name: 'brain.reflect',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description: '',
		input: z.object({
			target_id: z.string().uuid(),
			text: z.string().min(1).max(16_384),
			verdict: z.enum([...BELIEF, ...MEMORY]).default('')
		}),
		run: async (ctx, i) => {
			const [belief] = await ctx.db.query('SELECT id FROM brain_belief WHERE id = $1', [
				i.target_id
			]);
			if (!(belief ? BELIEF : MEMORY).includes(i.verdict) && !(belief && i.verdict === ''))
				throw new OpError(400, 'bad_input: verdict');
			await keep(ctx, i.target_id, i.verdict, i.text, (i as Written).session);
			if (!belief) return reflectOnMemory(ctx, i.target_id, i.text, i.verdict);
			// Without a verdict the question stays open and nothing is formed or retired; the
			// words are kept on it either way (I-112).
			await tx(ctx, (q) => answer(q, i.target_id, i.verdict, i.text, author(ctx)));
			if (i.verdict === '') return { belief: i.target_id, changed: false };
			return run('brain.believe', ctx, {
				belief: i.target_id,
				verdict: i.verdict,
				reason: i.text
			});
		}
	}),
	defineOp({
		name: 'brain.introduce',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description: '',
		input: z.object({
			agent_model: z.string().min(1).max(256),
			agent_name: z.string().max(256).default('')
		}),
		run: async (ctx, i) => {
			const { session } = i as Written;
			await sign(ctx, sessionOf(ctx, session), i.agent_model, i.agent_name);
			return { model: i.agent_model, session: sessionOf(ctx, session) };
		}
	}),
	defineOp({
		name: 'brain.page',
		kind: 'query',
		role: 'admin',
		mcp: true,
		description: '',
		input: z.object({}),
		run: async () => ({ url: `${config.appOrigin}/brain` })
	}),
	defineOp({
		name: 'brain.health',
		kind: 'query',
		role: 'admin',
		mcp: true,
		description: '',
		input: z.object({ session: z.string().min(1).max(256).optional() }),
		run: async (ctx, i) => {
			const [counts] = await ctx.db.query(
				`SELECT
				   (SELECT count(*)::int FROM brain_memory WHERE state = 'active') AS active,
				   (SELECT count(*)::int FROM brain_memory WHERE state = 'dormant') AS dormant,
				   (SELECT count(*)::int FROM brain_memory WHERE state = 'archived') AS archived,
				   (SELECT count(*)::int FROM brain_memory WHERE standing AND state <> 'archived') AS standing,
				   (SELECT count(*)::int FROM brain_belief WHERE status = 'active') AS beliefs,
				   (SELECT count(*)::int FROM brain_handoff WHERE status = 'active') AS handoffs,
				   (SELECT count(*)::int FROM brain_journal) AS journal,
				   (SELECT count(*)::int FROM brain_mail
				     WHERE author = 'person' AND delivered_at IS NULL) AS replies_waiting,
				   (SELECT max(at) FROM brain_cycle) AS last_cycle_at`
			);
			const [signed] = await ctx.db.query<{ model: string }>(
				'SELECT model FROM brain_session WHERE session = $1',
				[sessionOf(ctx, i.session)]
			);
			return { ...counts, you: { ...author(ctx), model: signed?.model ?? null } };
		}
	})
] as Op[];

/** What differs here from the wording above each: the op names, arguments and results. */
const HERE: Record<string, [keyof typeof WORDING, string]> = {
	'brain.context': [
		'context',
		'Returns structured items (as brain.wake), with one open question when the memory has one, plus matches for a query; no graph. Pass project (the repository name) to scope handoffs. Mark replies you have read with brain.shown.'
	],
	'brain.handoff': [
		'handoff',
		'Pass project (the repository folder name). Leave session out: it defaults to this MCP session, the one the next briefing in this session reads first. Returns { handoff }. Take one down with brain.handoff_remove.'
	],
	'brain.journal': ['journal', 'Empty text returns { entries }.'],
	'brain.mail': ['note', "This is mnemos_note. The person's page is brain.page."],
	'brain.page': ['page', 'Returns { url } of the Brain view on the dashboard; it takes no input.'],
	'brain.capture': [
		'capture',
		'The words go in text, not content. Pass project (the repository folder name, e.g. maia.city) for work on one repository; leave it out for what holds everywhere: both are briefed. standing counts in a briefing only when a person wrote it. There is one shared brain, so there is no shared flag.'
	],
	'brain.recall': [
		'recall',
		'Takes query and limit. Finds memories by words and meaning, and beside them handoffs and journal entries that share its words ({ items, handoffs, journal }); notes are not searched. An id is not a query: read a memory or note whole with brain.get { id }; handoffs, journal entries, beliefs and replies have no read by id. No standing or include_archived.'
	],
	'brain.correct': [
		'correct',
		'Takes id, text (the corrected words) and impact. Forgetting is brain.forget; there is no query or action. A belief is corrected with brain.belief_correct; standing is set at capture only.'
	],
	'brain.maintain': [
		'maintain',
		'Decay only. brain.upkeep runs the whole cycle (decay, linking, lessons, questions), shallow or deep.'
	],
	'brain.reflect': [
		'reflect',
		"target_id is a memory or belief id (brain.wake's question gives it). Your words are kept on the question whatever the verdict; without a verdict a belief's question stays open. Correct with brain.correct. A person's standing rule cannot be changed by an agent."
	],
	'brain.introduce': ['introduce', 'The agent and person are already known from your token.'],
	'brain.health': ['health', 'Returns counts and who you are signed as; no watchdog lines.']
};

const worded = (op: Op): Op => {
	const entry = HERE[op.name];
	if (!entry) return op;
	const here = `${entry[1]} The memory tools it names (mnemos_x) are the brain.x operations here.`;
	const own = op.description ? ` ${op.description}` : '';
	return { ...op, description: `${WORDING[entry[0]]}\n\nHere: ${here}${own}` };
};

export const agentBrainOps = [
	...stored.map((op) => (op === journal ? journalOp : op)),
	...added,
	...wakeOps
].map((op) => worded(guarded(op as Op)));
