// avenMAIA (I-29): Maia City's own orchestrating agent. Admins talk to her; she reads and
// writes only through the two tools every agent has (search, execute), as the admin who
// asked, marked as agent avenMAIA. Her job is delegation: ideas, definitions, assignments.
import * as z from 'zod';
import { EXECUTE_DESCRIPTION, executeOps, SEARCH_DESCRIPTION, searchOps } from '../agent-tools';
import { getAiGateway, type AiMessage, type ToolDef } from '../ai';
import type { User } from '../identity';
import { buildInstructions } from '../instructions';
import { defineOp, OpError, type OpContext } from './registry';

const MAX_ROUNDS = 8;

/**
 * What avenMAIA may run (I-12): she coordinates, she does not define. Reads, ideas, delegation,
 * messages and trace; goals, research, todos, gates and moves past idea are written by the
 * Claude sessions and external agents that take the work.
 */
const MAIA_OPS = new Set([
	'intent.list',
	'intent.get',
	'intent.create',
	'intent.delegate',
	'intent.message',
	'trace.append',
	'gate.list',
	'gate.get',
	'gate.library',
	'resource.list',
	'resource.get',
	'resource.library',
	'dashboard.summary'
]);
const allowed = (c: { op: string; input?: Record<string, unknown> }) =>
	MAIA_OPS.has(c.op) &&
	!(c.op === 'intent.create' && c.input?.state !== undefined && c.input.state !== 'idea') &&
	!(c.op === 'intent.create' && (c.input?.goal || c.input?.research));

const ROLE = `You are avenMAIA, Maia City's orchestrator. You turn the admin's words into intents: capture them as ideas (intent.create, title and description only), delegate them to Claude (intent.delegate with to: 'claude'), and send the working agent messages (intent.message). You do not define intents: research, goals, gates and todos are written by the Claude sessions that take the work, and you cannot write them. You act only through the tools below, as the admin you are talking to; everything you write is recorded under your name. Be brief, say what you changed, and ask before anything you cannot undo.`;

function tools(user: User): ToolDef[] {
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
								properties: { op: { type: 'string' }, input: { type: 'object' } }
							}
						}
					}
				}
			}
		}
	];
}

/** Runs one tool call; a malformed call is reported back to the model, not thrown. */
async function runTool(user: User, name: string, args: string) {
	const input = (() => {
		try {
			return JSON.parse(args || '{}') as {
				query?: string;
				calls?: { op: string; input?: Record<string, unknown> }[];
			};
		} catch {
			return null;
		}
	})();
	if (!input) return { ok: false, result: { error: 'arguments are not JSON' } };
	if (name === 'search') return { ok: true, result: searchOps(user, input.query) };
	if (name === 'execute' && Array.isArray(input.calls)) {
		const calls = input.calls.slice(0, 20);
		const refused = calls.findIndex((c) => !allowed(c));
		if (refused >= 0) {
			const ran = await executeOps(user, calls.slice(0, refused));
			const results = [
				...ran.results,
				{ op: calls[refused].op, ok: false as const, error: 'not_for_avenmaia' }
			];
			return { ok: false, result: { results, stoppedAt: refused } };
		}
		const r = await executeOps(user, calls);
		return { ok: !('stoppedAt' in r), result: r };
	}
	return { ok: false, result: { error: `unknown tool ${name}` } };
}

/** The chat's input: the conversation so far, newest last. */
export const maiaChatInput = z.object({
	messages: z
		.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(20_000) }))
		.min(1)
		.max(40)
});
export type MaiaStep = { tool: string; input: string; ok: boolean };
export type MaiaReply = { reply: string; steps: MaiaStep[]; receipts: string[] };
/** I-38: what a reader sees while avenMAIA works: her text as it streams, each tool call as it starts and as it ends, and a reset when a round's text turns out to precede tool calls. */
export type MaiaEvents = {
	text(delta: string): void;
	call(call: { tool: string; input: string }): void;
	step(step: MaiaStep): void;
	reset(): void;
};

/** One conversation turn with avenMAIA: rounds of model answers and tool calls until she replies. */
export async function chatWithMaia(
	ctx: OpContext,
	messages: z.output<typeof maiaChatInput>['messages'],
	events?: MaiaEvents
): Promise<MaiaReply> {
	const gateway = getAiGateway();
	if (!gateway) throw new OpError(400, 'ai_unavailable');
	const as: User = {
		...ctx.user,
		agent: true,
		client: 'avenMAIA',
		session: `avenmaia-${crypto.randomUUID()}`
	};
	const convo: AiMessage[] = [
		{ role: 'system', content: `${ROLE}\n\n${await buildInstructions(ctx, ctx.user)}` },
		...messages
	];
	const steps: MaiaStep[] = [];
	const receipts: string[] = [];
	for (let round = 0; round < MAX_ROUNDS; round++) {
		const answer = await gateway.chat({ messages: convo, tools: tools(as), onText: events?.text });
		if (!answer.verified) throw new OpError(400, 'unverified_answer');
		if (answer.receiptId) receipts.push(answer.receiptId);
		const calls = answer.message.tool_calls ?? [];
		if (!calls.length) return { reply: answer.message.content ?? '', steps, receipts };
		events?.reset();
		convo.push(answer.message);
		for (const c of calls) {
			events?.call({ tool: c.function.name, input: c.function.arguments.slice(0, 2000) });
			const r = await runTool(as, c.function.name, c.function.arguments);
			const step = { tool: c.function.name, input: c.function.arguments.slice(0, 2000), ok: r.ok };
			steps.push(step);
			events?.step(step);
			convo.push({
				role: 'tool',
				tool_call_id: c.id,
				content: JSON.stringify(r.result).slice(0, 50_000)
			});
		}
	}
	return {
		reply: `I stopped after ${MAX_ROUNDS} rounds of tool calls; ask me to continue.`,
		steps,
		receipts
	};
}

export const maiaOps = [
	defineOp({
		name: 'maia.chat',
		kind: 'mutation',
		role: 'admin',
		mcp: false,
		description:
			"Talk to avenMAIA. She answers and acts through search and execute as you, marked as agent avenMAIA; every answer's receipt from the attested model is verified before any tool runs. The browser streams the same conversation from POST /api/maia/stream.",
		input: maiaChatInput,
		run: (ctx, { messages }) => chatWithMaia(ctx, messages)
	})
];
