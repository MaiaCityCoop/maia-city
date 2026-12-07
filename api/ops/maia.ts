// avenMAIA (I-29): Maia City's own orchestrating agent. Admins talk to her; she reads and
// writes only through the two tools every agent has (search, execute), as the admin who
// asked, marked as agent avenMAIA. Her job is delegation: ideas, definitions, assignments.
import * as z from 'zod';
import { EXECUTE_DESCRIPTION, executeOps, SEARCH_DESCRIPTION, searchOps } from '../agent-tools';
import { getAiGateway, type AiMessage, type ToolDef } from '../ai';
import type { User } from '../identity';
import { buildInstructions } from '../instructions';
import { type Call, firstRefused, refusedReply } from '../maia-policy';
import { defineOp, OpError } from './registry';

const MAX_ROUNDS = 8;

const ROLE = `You are avenMAIA, Maia City's orchestrator. You turn the admin's words into intents: capture them as ideas (intent.create, title and description only), delegate them to Claude (intent.delegate with to: 'claude'), and send the working agent messages (intent.message). When the admin asks, you archive an intent that is still an idea (intent.move with state 'archived'). You do not define intents: research, goals, gates and todos are written by the Claude sessions that take the work, and you cannot write them. If a call is refused (not_for_avenmaia), your turn ends and the admin is told; do not plan around it. You act only through the tools below, as the admin you are talking to; everything you write is recorded under your name. Be brief, say what you changed, and ask before anything you cannot undo.`;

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

/** An intent's state as she sees it; undefined when it cannot be read (the op then reports it). */
async function stateOf(user: User, intent: unknown) {
	const r = await executeOps(user, [{ op: 'intent.get', input: { intent } }]);
	const first = r.results[0];
	return first?.ok ? (first.result as { state?: string }).state : undefined;
}

/**
 * Runs one tool call; a malformed call is reported back to the model, not thrown. A call she
 * may not run comes back with refused set, which ends her turn (I-42).
 */
async function runTool(
	user: User,
	name: string,
	args: string
): Promise<{ ok: boolean; refused?: string; result: unknown }> {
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
		const calls: Call[] = input.calls.slice(0, 20);
		const refused = await firstRefused(calls, (intent) => stateOf(user, intent));
		if (refused >= 0) {
			const ran = await executeOps(user, calls.slice(0, refused));
			const results = [
				...ran.results,
				{ op: calls[refused].op, ok: false as const, error: 'not_for_avenmaia' }
			];
			return { ok: false, refused: calls[refused].op, result: { results, stoppedAt: refused } };
		}
		const r = await executeOps(user, calls);
		return { ok: !('stoppedAt' in r), result: r };
	}
	return { ok: false, result: { error: `unknown tool ${name}` } };
}

export const maiaOps = [
	defineOp({
		name: 'maia.chat',
		kind: 'mutation',
		role: 'admin',
		mcp: false,
		description:
			"Talk to avenMAIA. She answers and acts through search and execute as you, marked as agent avenMAIA; every answer's receipt from the attested model is verified before any tool runs.",
		input: z.object({
			messages: z
				.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(20_000) }))
				.min(1)
				.max(40)
		}),
		run: async (ctx, { messages }) => {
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
			const steps: { tool: string; input: string; ok: boolean }[] = [];
			const receipts: string[] = [];
			const emit = ctx.emit ?? (() => {});
			for (let round = 0; round < MAX_ROUNDS; round++) {
				// Deltas are shown as unverified (I-33); nothing acts on them until verified.
				let streamed = false;
				const answer = await gateway.chat({
					messages: convo,
					tools: tools(as),
					onDelta: (text) => ((streamed = true), emit('text-delta', { round, text }))
				});
				if (!answer.verified) {
					emit('withdrawn', { round });
					throw new OpError(400, 'unverified_answer');
				}
				emit('verified', { round });
				if (!streamed && answer.message.content)
					emit('text-delta', { round, text: answer.message.content });
				if (answer.receiptId) receipts.push(answer.receiptId);
				const calls = answer.message.tool_calls ?? [];
				if (!calls.length) return { reply: answer.message.content ?? '', steps, receipts };
				convo.push(answer.message);
				for (const c of calls) {
					const input = c.function.arguments.slice(0, 2000);
					emit('step-started', { round, tool: c.function.name, input });
					const r = await runTool(as, c.function.name, c.function.arguments);
					steps.push({ tool: c.function.name, input, ok: r.ok });
					emit('step-done', { round, tool: c.function.name, ok: r.ok });
					convo.push({
						role: 'tool',
						tool_call_id: c.id,
						content: JSON.stringify(r.result).slice(0, 50_000)
					});
					// A refusal ends the turn: asking the model again only retried it (I-42).
					if (r.refused) return { reply: refusedReply(r.refused), steps, receipts };
				}
			}
			return {
				reply: `I stopped after ${MAX_ROUNDS} rounds of tool calls; ask me to continue.`,
				steps,
				receipts
			};
		}
	})
];
