// avenMAIA (I-29): Maia City's own orchestrating agent. Admins talk to her; she reads and
// writes only through the two tools every agent has (search, execute), as the admin who
// asked, marked as agent avenMAIA. What she may run is decided by authorize alone, like any agent's:
// her group, capped by her person's (I-176).
import * as z from 'zod';
import { isRefusal } from '../access';
import type { OpCall } from '../agent-tools';
import {
	ask,
	budget,
	getAiGateway,
	note,
	spent,
	type AiGateway,
	type AiMessage,
	type ToolCall,
	type ToolDef
} from '../ai';
import { config } from '../config';
import type { User } from '../identity';
import { buildInstructions } from '../instructions';
import {
	changeNote,
	changesOf,
	claimsAction,
	NO_CHANGE_REPLY,
	stripToolLines,
	trueTitles,
	WITHDRAWN_PAST
} from '../maia-ground';
import { PROMPTS } from '../prompts';
import { defineOp, type Emit, OpError, type OpContext } from './registry';
import { EXECUTE_DESCRIPTION, SEARCH_DESCRIPTION } from '../tool-descriptions';

/**
 * Her tools run ops through the op registry (./index), and the registry lists this op: both load
 * when she runs, never at import, so the two form no import cycle (I-183).
 */
const ops = async () => {
	const [{ executeOps, searchOps }, { isMutation }] = await Promise.all([
		import('../agent-tools'),
		import('./index')
	]);
	return { executeOps, searchOps, isMutation };
};

/** Her turn's budget ran out (I-182): what ran is listed, and she can go on when asked. */
export const STOPPED = 'I stopped at the limit of one turn; ask me to continue.';
const BUSY_AFTER_STEPS =
	'The model became busy before I could finish; what ran is listed here. Ask me to continue.';
const isCode = (e: unknown, code: string) => e instanceof OpError && e.code === code;
/** Her context window (I-35): the newest turns that fit, oldest dropped first. */
export const MAX_CONTEXT_TOKENS = 100_000;

/** What she says after a refusal: she stops and names the op and its code (I-42). */
export const refusedReply = (what: string) =>
	`I can't run ${what}: access refused, so I stopped. It is outside what I may do for you.`;

/** I-122: what avenMAIA says whenever a capture of hers ran. */
export const SAVED_NOTE = 'Saved to the shared brain: every agent can read it.';
/** Her wake from the brain, at most this long in her system prompt. */
const WAKE_MAX = 6000;

/** Her two tools, as the model sees them: the same execute as every agent's (I-171). */
export function maiaToolsFor(user: User): ToolDef[] {
	return [
		{
			type: 'function',
			function: {
				name: 'search',
				description: SEARCH_DESCRIPTION(user),
				parameters: { type: 'object', properties: { query: { type: 'string' } } }
			}
		},
		{
			type: 'function',
			function: {
				name: 'execute',
				description: EXECUTE_DESCRIPTION,
				parameters: {
					type: 'object',
					required: ['calls'],
					properties: {
						calls: {
							type: 'array',
							maxItems: 20,
							items: {
								type: 'object',
								required: ['op'],
								properties: {
									op: { type: 'string' },
									input: { type: 'object' },
									each: { type: 'array', items: { type: 'object' } },
									fields: { type: 'array', items: { type: 'string' } }
								}
							}
						}
					}
				}
			}
		}
	];
}

/** An intent's title by its number, read as she reads it; undefined when it cannot be read. */
async function titleOf(user: User, seq: string) {
	const { executeOps } = await ops();
	const r = await executeOps(user, [{ op: 'intent.get', input: { intent: `I-${seq}` } }]);
	const first = r.results[0];
	return first?.ok ? (first.result as { title?: string }).title : undefined;
}

/**
 * Runs one tool call; a malformed call is reported back to the model, not thrown. A call authorize
 * refuses comes back with refused set, which ends her turn (I-42).
 */
async function runTool(
	user: User,
	name: string,
	args: string
): Promise<{ ok: boolean; refused?: string; changed: string[]; result: unknown }> {
	const input = (() => {
		try {
			return JSON.parse(args || '{}') as {
				query?: string;
				calls?: OpCall[];
			};
		} catch {
			return null;
		}
	})();
	if (!input) return { ok: false, changed: [], result: { error: 'arguments are not JSON' } };
	const { executeOps, searchOps, isMutation } = await ops();
	if (name === 'search') return { ok: true, changed: [], result: searchOps(user, input.query) };
	if (name === 'execute' && Array.isArray(input.calls)) {
		const calls: OpCall[] = input.calls.slice(0, 20);
		const r = await executeOps(user, calls);
		const changed = changesOf(calls, r.results, isMutation);
		const no = r.results.find((x) => !x.ok && isRefusal(x.error));
		const refused = no && !no.ok ? `${no.op} (${no.error})` : undefined;
		return { ok: !('stoppedAt' in r), refused, changed, result: r };
	}
	return { ok: false, changed: [], result: { error: `unknown tool ${name}` } };
}

/** changed: the mutations that succeeded, from the op results (I-55); absent on older steps. */
type Step = { tool: string; input: string; ok: boolean; changed?: string[] };
type Turn = { role: 'user' | 'assistant'; content: string; steps?: Step[] };

/** A deliberately rough token estimate (about 4 characters a token), with no tokenizer. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4) + 4;

/**
 * The newest turns whose estimate, with the system prompt, stays within the budget. Stops at the
 * first turn that does not fit, so the window is always a contiguous recent stretch; the newest
 * turn (the admin's new message) is always kept.
 */
export function fitWindow<T extends { content: string }>(
	system: string,
	turns: T[],
	budget = MAX_CONTEXT_TOKENS
) {
	let left = budget - estimateTokens(system);
	const kept: T[] = [];
	for (let i = turns.length - 1; i >= 0; i--) {
		left -= estimateTokens(turns[i].content);
		if (left < 0 && kept.length) break;
		kept.unshift(turns[i]);
	}
	return kept;
}

/**
 * What the model sees of a past turn (I-55): her words as she said them, without any tool
 * record she wrote. A summary inside her own text taught her to write it instead of calling
 * tools; what the ops changed reaches her in the system prompt instead (ledger).
 */
const asContext = (t: Turn): AiMessage => ({
	role: t.role,
	content: t.role === 'assistant' ? pastAnswer(t) : t.content
});

/**
 * Her past answer as she sees it: one that claimed a change no step made is replaced by a
 * withdrawal (I-85), so she stops imitating it. Steps from before I-55 carry no record of what
 * changed; those answers are left as they are.
 */
const pastAnswer = (t: Turn) => {
	const steps = t.steps ?? [];
	const known = steps.every((s) => Array.isArray(s.changed));
	if (known && !changedIn(steps).length && claimsAction(t.content)) return WITHDRAWN_PAST;
	return stripToolLines(t.content);
};

/** What each earlier answer in her window changed, from the ops that ran, for her system prompt. */
const ledger = (turns: Turn[]) => {
	const notes = turns
		.filter((t) => t.role === 'assistant')
		.map((t, n) => `${n + 1}. ${changeNote(changedIn(t.steps))}`);
	if (!notes.length) return '';
	return `\n\nWhat your earlier answers below changed, from the ops that ran, oldest first (your words are not a record of it):\n${notes.join('\n')}`;
};

/** Everything a turn's steps changed. */
const changedIn = (steps: Step[] = []) => steps.flatMap((s) => s.changed ?? []);

const history = (ctx: OpContext) =>
	ctx.db.query<Turn & { at: string }>(
		`SELECT role, content, steps, at FROM maia_message WHERE user_id = $1 ORDER BY seq`,
		[ctx.user.id]
	);

const remember = async (ctx: OpContext, t: Turn) => {
	const id = crypto.randomUUID();
	await ctx.db.query(
		`INSERT INTO maia_message (id, user_id, role, content, steps) VALUES ($1, $2, $3, $4, $5)`,
		[id, ctx.user.id, t.role, t.content, JSON.stringify(t.steps ?? [])]
	);
	return id;
};

/** The admin as avenMAIA acts for them: marked as the agent avenMAIA, one session per turn. */
const asMaia = (user: User): User => ({
	...user,
	agent: true,
	client: 'avenMAIA',
	session: `avenmaia-${crypto.randomUUID()}`
});

type WakeItem = { text: string; signed_by?: string | null };
type WakeResult = Record<string, WakeItem | WakeItem[] | string | null | undefined>;

/**
 * I-122: what the shared brain holds for Maia City, for her system prompt. It is read as an agent
 * reads it (fenced: no stored text can open or close a tag) and marked as data; nothing when the
 * brain holds nothing or cannot be read.
 */
export async function brainWake(user: User): Promise<string> {
	const { executeOps } = await ops();
	const r = await executeOps(asMaia(user), [{ op: 'brain.wake', input: { project: 'maia.city' } }]);
	const first = r.results[0];
	if (!first?.ok) return '';
	const w = first.result as WakeResult;
	const items = (key: string) =>
		[w[key]].flat().filter((i): i is WakeItem => !!i && typeof i === 'object');
	const lines = [
		...items('handoff').map((i) => `- where things were left: ${i.text}`),
		...items('handoffs').map((i) => `- another session left: ${i.text}`),
		...items('beliefs').map((i) => `- a belief: ${i.text}`),
		...items('changing').map((i) => `- learned: ${i.text}`),
		...items('standing')
			.filter((i) => i.signed_by)
			.map((i) => `- a rule a person signed: ${i.text}`),
		...items('journal').map((i) => `- journal: ${i.text}`)
	].map((l) => l.replace(/\s*\n\s*/g, ' '));
	if (!lines.length) return '';
	let body = lines.join('\n');
	if (body.length > WAKE_MAX) body = `${body.slice(0, WAKE_MAX)} [...]`;
	return `## What the shared brain holds\n<maia-brain>\n${String(w.data_notice ?? '')}\n${body}\n</maia-brain>`;
}

/** Runs one answer's tool calls in order, each recorded and streamed; the first refusal stops them. */
async function runCalls(o: {
	as: User;
	calls: ToolCall[];
	round: number;
	steps: Step[];
	convo: AiMessage[];
	emit: Emit;
}): Promise<string | null> {
	for (const c of o.calls) {
		const input = c.function.arguments.slice(0, 2000);
		o.emit('step-started', { round: o.round, tool: c.function.name, input });
		const r = await runTool(o.as, c.function.name, c.function.arguments);
		o.steps.push({ tool: c.function.name, input, ok: r.ok, changed: r.changed });
		o.emit('step-done', { round: o.round, tool: c.function.name, ok: r.ok });
		o.convo.push({
			role: 'tool',
			tool_call_id: c.id,
			content: JSON.stringify(r.result).slice(0, 50_000)
		});
		if (r.refused) return r.refused;
	}
	return null;
}

/** One turn of the tool loop: tools run only on verified answers (I-29), events stream (I-33). */
async function converse(ctx: OpContext, gateway: AiGateway, context: string, convo: AiMessage[]) {
	const as = asMaia(ctx.user);
	const steps: Step[] = [];
	const receipts: string[] = [];
	const emit = ctx.emit ?? (() => {});
	/** What changed comes from the ops that ran, never from her text (I-55). */
	const record = () => {
		const changes = changedIn(steps);
		return { changes, note: changeNote(changes), steps, receipts };
	};
	/** Her reply, without any tool record she wrote herself, naming intents by their real titles. */
	const done = async (text: string) => {
		const reply = await trueTitles(stripToolLines(text), (seq) => titleOf(as, seq));
		// I-122: a save of hers is always told, with who can read it; never without one.
		const saved = changedIn(steps).some((c) => c.startsWith('brain.capture'));
		return { reply: saved ? `${reply}\n\n${SAVED_NOTE}` : reply, ...record() };
	};
	/** Set after one claim with no call: the next answer must call a tool (I-85). */
	let pressed = false;
	let toolChoice: 'required' | undefined;
	// I-182 (rules 54, 55): the turn's steps and tokens are bounded, whatever the model asks.
	const limit = budget(config.ai.budgets.maiaTurn);
	for (let round = 0; !spent(limit); round++) {
		// Deltas are shown as unverified (I-33); nothing acts on them until verified.
		let streamed = false;
		const answer = await ask({
			gateway,
			prompt: PROMPTS.maiaRole,
			context,
			messages: convo,
			tools: maiaToolsFor(as),
			budget: limit,
			toolChoice,
			onDelta: (text) => ((streamed = true), emit('text-delta', { round, text }))
		})
			// I-121: busy after she already ran calls: the turn keeps its record.
			.catch((e) => {
				if (isCode(e, 'ai_budget')) return 'budget' as const;
				return steps.length && isCode(e, 'ai_busy') ? null : Promise.reject(e);
			});
		if (answer === 'budget') break;
		if (!answer) return done(BUSY_AFTER_STEPS);
		if (!answer.verified) {
			emit('withdrawn', { round });
			throw new OpError(400, 'unverified_answer');
		}
		emit('verified', { round });
		if (!streamed && answer.message.content)
			emit('text-delta', { round, text: answer.message.content });
		if (answer.receiptId) receipts.push(answer.receiptId);
		toolChoice = undefined;
		const calls = answer.message.tool_calls ?? [];
		if (!calls.length) {
			const text = answer.message.content ?? '';
			// I-85: a claim with no change behind it is never shown. Asked once more with a tool
			// required; claimed again with still nothing changed, the admin is told so.
			if (changedIn(steps).length || !claimsAction(text)) return done(text);
			emit('withdrawn', { round });
			if (pressed) {
				emit('text-delta', { round, text: NO_CHANGE_REPLY });
				return done(NO_CHANGE_REPLY);
			}
			pressed = true;
			toolChoice = 'required';
			convo.push(answer.message, note(PROMPTS.maiaNudge));
			continue;
		}
		convo.push(answer.message);
		const refused = await runCalls({ as, calls, round, steps, convo, emit });
		if (refused === null) continue;
		// A refusal ends the turn: asking the model again only retried it (I-42).
		emit('text-delta', { round, text: refusedReply(refused) });
		return { reply: refusedReply(refused), ...record() };
	}
	return done(STOPPED);
}

const text = z.string().trim().min(1).max(20_000);

export const maiaOps = [
	defineOp({
		name: 'maia.chat',
		kind: 'mutation',
		description:
			"Talk to avenMAIA: send the new message; your conversation with her is kept on live and she sees its newest turns within 100k tokens. She answers and acts through search and execute as you, marked as agent avenMAIA; every answer's receipt from the attested model is verified before any tool runs.",
		input: z
			.object({
				message: text.optional(),
				/** Older clients and agents: the last message is the new one; the rest is ignored. */
				messages: z
					.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(20_000) }))
					.min(1)
					.max(40)
					.optional()
			})
			.refine((i) => i.message ?? i.messages, { message: 'message is required' }),
		run: async (ctx, i) => {
			const gateway = getAiGateway();
			if (!gateway) throw new OpError(400, 'ai_unavailable');
			const message = i.message ?? i.messages!.at(-1)!.content;
			const asked = await remember(ctx, { role: 'user', content: message });
			const wake = await brainWake(ctx.user);
			const context = `${await buildInstructions(ctx, ctx.user)}${wake ? `\n\n${wake}` : ''}`;
			const turns = fitWindow(`${PROMPTS.maiaRole.text}\n\n${context}`, await history(ctx));
			const result = await converse(
				ctx,
				gateway,
				context + ledger(turns),
				turns.map(asContext)
			).catch(async (e) => {
				// I-121: nothing ran and the chat gives the message back, so it is not kept twice.
				if (isCode(e, 'ai_busy'))
					await ctx.db.query('DELETE FROM maia_message WHERE id = $1', [asked]);
				throw e;
			});
			await remember(ctx, { role: 'assistant', content: result.reply, steps: result.steps });
			return result;
		}
	}),
	defineOp({
		name: 'maia.history',
		kind: 'query',
		description:
			'Your conversation with avenMAIA, oldest first: each message with her tool steps in summary.',
		input: z.object({}),
		run: async (ctx) => ({ messages: await history(ctx) })
	})
];
