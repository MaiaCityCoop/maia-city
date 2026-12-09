// I-26: a message sent to a claimed intent reaches the running session within one step. After
// every tool call of the main loop the mod reads intent.inbox for the intent this session
// holds and attaches the unread messages to that tool's result as context the model reads
// next. No claude-code imports: the gate (gates/inbox-hook.test.ts) runs this under bun test.

export type InboxCall = { op: string; input?: Record<string, unknown> };
/** Runs ops through the session's maia MCP; returns each op's result or throws. */
export type InboxExec = (calls: InboxCall[]) => Promise<unknown[]>;
export type InboxClaim = { intent: string; name: string; token: number };
export type InboxMessage = { body: string; sender: string };
/** The tool call as the hook sees it: which tool, which loop, and the ops of a maia execute. */
export type InboxStep = { tool: string; agentId?: string; calls?: InboxCall[] };
/**
 * What a tool.call hook resolves to, as far as this module reads and writes it. A result carries
 * more (the tool's own output), which passes through untouched: without the index signature every
 * field here is optional, and TypeScript refuses a result that shares none of them (I-90).
 */
export type InboxResult = { deny?: string; context?: readonly string[]; [key: string]: unknown };

/** The context entry the model reads after the tool's result. */
export function inboxText(name: string, messages: InboxMessage[]): string {
	return [
		`Messages from the Maia City board for ${name}, sent while you work (each is delivered once):`,
		...messages.map((m) => `- ${m.sender}: ${m.body}`)
	].join('\n');
}

/** Whether this step should read the inbox: a held claim, the main loop, a call that ran, and not the agent's own inbox read. */
export function readsInbox(
	held: InboxClaim | null,
	step: InboxStep,
	ran: InboxResult
): held is InboxClaim {
	if (!held || step.agentId || ran.deny !== undefined) return false;
	// The agent's own inbox read, whatever the live server is called here (I-200): an execute call's ops.
	if (step.calls?.some((c) => c.op === 'intent.inbox')) return false;
	return true;
}

/**
 * The tool's result with the claimed intent's unread messages attached as context. Never
 * throws: a failed read leaves the result as it was (the messages stay unread for the next step).
 */
export async function deliverInbox<R extends InboxResult>(
	exec: InboxExec,
	held: InboxClaim | null,
	step: InboxStep,
	ran: R
): Promise<R> {
	if (!readsInbox(held, step, ran)) return ran;
	try {
		const [inbox] = (await exec([
			{ op: 'intent.inbox', input: { intent: held.intent, token: held.token } }
		])) as [{ messages?: InboxMessage[] } | undefined];
		const messages = inbox?.messages ?? [];
		if (!messages.length) return ran;
		return { ...ran, context: [...(ran.context ?? []), inboxText(held.name, messages)] };
	} catch {
		return ran;
	}
}
