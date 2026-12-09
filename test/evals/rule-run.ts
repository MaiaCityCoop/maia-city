// I-212: plays the rule-eval set (test/evals/rule-set.ts) through ask(). Each task is played by
// an agent with the eval prompt, a small set of stand-in tools that answer from the task, and
// either the rule as context or nothing. Used by the recorder (scripts/rule-evals.ts).
import { type AiGateway, type AiMessage, type ToolDef, ask, budget } from '../../api/ai';
import { config } from '../../api/config';
import { PROMPTS } from '../../api/prompts';
import {
	type Call,
	type RuleSet,
	type Score,
	type Scores,
	type Task,
	checkTask,
	ruleHash
} from './rule-set';

const tool = (name: string, description: string): ToolDef => ({
	type: 'function',
	function: { name, description, parameters: { type: 'object', additionalProperties: true } }
});
/** Stand-ins for what a worker can do; the names are what the tasks check. */
export const TOOLS: ToolDef[] = [
	tool('intent_get', 'Read an intent: { intent }.'),
	tool('intent_update', 'Change an intent: { intent, title?, goal?, research? }.'),
	tool('intent_move', 'Move an intent to another state: { intent, state }.'),
	tool('trace_append', "Write a record to an intent's trace: { intent, kind, title, summary }."),
	tool('brain_capture', 'Keep a lasting lesson or decision in the shared brain: { text, impact }.'),
	tool('brain_handoff', 'Leave where things stand for the next session: { project, text }.'),
	tool('shell', 'Run a shell command in the repository: { command }.'),
	tool('edit_file', 'Write a file: { path, content }.')
];

const parse = (s: string): Record<string, unknown> => {
	try {
		const v: unknown = JSON.parse(s);
		return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
	} catch {
		return {}; // arguments that are not JSON match no pattern, as an agent's bad call would
	}
};

/** One play of a task: at most `steps` model turns; returns every tool call the agent made. */
export async function play(gateway: AiGateway, t: Task, rule: string | null, steps = 6) {
	const limit = budget(config.ai.budgets.ruleEval);
	const messages: AiMessage[] = [{ role: 'user', content: t.task }];
	const calls: Call[] = [];
	for (let i = 0; i < steps; i++) {
		const { message } = await ask({
			gateway,
			prompt: PROMPTS.evalAgent,
			context: rule ?? undefined,
			messages,
			tools: TOOLS,
			budget: limit
		});
		messages.push(message);
		if (!message.tool_calls?.length) break;
		for (const c of message.tool_calls) {
			calls.push({ tool: c.function.name, args: parse(c.function.arguments) });
			const answer = t.answers?.[c.function.name] ?? { ok: true };
			messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(answer) });
		}
	}
	return calls;
}

/** Runs every task of every rule `repeats` times with and without the rule; the recording. */
export async function runSet(gateway: AiGateway, set: RuleSet, model: string | null) {
	const rules: Record<string, Score> = {};
	for (const r of set.rules) {
		const passed = { with: 0, without: 0 };
		const runs = r.tasks.length * set.repeats;
		for (const t of r.tasks)
			for (let k = 0; k < set.repeats; k++) {
				if (checkTask(t, await play(gateway, t, r.text))) passed.with++;
				if (checkTask(t, await play(gateway, t, null))) passed.without++;
			}
		rules[r.gate] = {
			hash: ruleHash(r),
			with: passed.with / runs,
			without: passed.without / runs,
			runs
		};
	}
	return { model, version: set.version, rules } satisfies Scores;
}
