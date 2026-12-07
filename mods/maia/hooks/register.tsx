// Maia City inside Claude Code (I-31). The board is the source of work: this mod lists the
// intents ready to build, takes one for this session (intent.claim: a lease with a fencing
// token), keeps the lease alive every turn, delivers board messages (intent.inbox) as
// prompts, and records the PR on the intent when `gh pr create` runs. Everything goes
// through the session's own `maia` MCP connection, so it needs no token of its own.
import { atom, read, update } from 'claude-code';
import type { Register } from 'claude-code';

import type { BoardState, HeldClaim, ReadyIntent } from '../types';

/** The maia MCP this mod ships (.mcp.json); connect() names it as /mcp lists it. */
let SERVER = 'maia';
const PANE = 'maia-board';
const POLL_MS = 60_000;
const HEARTBEAT_MS = 4 * 60_000;

const board = atom(
	{ plugin: 'maia', key: 'board' } as const,
	{ ready: [], delegated: [], error: null, checkedAt: null } as BoardState,
	{ shape: 'board-2' }
);
const claim = atom({ plugin: 'maia', key: 'claim' } as const, null as HeldClaim | null, {
	shape: 'claim-1'
});

type Call = { op: string; input?: Record<string, unknown> };
type Result = { op: string; ok: boolean; result?: unknown; error?: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Api = any;

/** Runs ops through the MCP's execute tool; returns each op's result or throws its error. */
async function execute($: Api, calls: Call[]): Promise<unknown[]> {
	const res = await $.mcp.call(SERVER, 'execute', { calls });
	const text = res.content.find((c: { type: string }) => c.type === 'text')?.text ?? '{}';
	const body = JSON.parse(text) as { results?: Result[] };
	const failed = body.results?.find((r) => !r.ok);
	if (res.isError || failed) throw new Error(failed?.error ?? 'maia MCP call failed');
	return (body.results ?? []).map((r) => r.result);
}

async function refresh($: Api) {
	try {
		const [list] = (await execute($, [{ op: 'intent.list' }])) as [
			Array<ReadyIntent & { claim_agent: string | null; delegate_to?: string | null }>
		];
		const free = list.filter(
			(i) => ['idea', 'defined', 'working'].includes(i.state) && !i.claim_agent
		);
		const delegated = free.filter((i) => i.delegate_to === 'claude');
		const ready = free.filter((i) => i.state === 'defined' && i.delegate_to !== 'claude');
		await update($, board, () => ({
			ready,
			delegated,
			error: null,
			checkedAt: new Date().toISOString()
		}));
	} catch (e) {
		await update($, board, (b) => ({ ...b, error: e instanceof Error ? e.message : String(e) }));
	}
}

/** The brief as the first prompt of the work: what to build and the rules it is judged by. */
function briefPrompt(name: string, brief: Record<string, unknown>) {
	const todos = (brief.todos as { title: string; done: boolean }[]) ?? [];
	const gates = (
		(brief.gates as { name: string; title: string; scope: string; required: boolean }[]) ?? []
	).filter((g) => g.required);
	return [
		`You have claimed ${name}: ${brief.title}. Build it now.`,
		`## Goal\n${brief.goal || '(none written)'}`,
		gates.length
			? `## Its gates (CI measures them; they decide)\n${gates.map((g) => `- ${g.name} ${g.title}`).join('\n')}`
			: '',
		todos.length
			? `## Todos\n${todos.map((t) => `- [${t.done ? 'x' : ' '}] ${t.title}`).join('\n')}`
			: '',
		`Read the full brief with intent.get ${name} through the maia MCP. Work on a branch from main, one PR into main; write trace records at checkpoints and tick todos as you go. The claim is kept alive for you.`
	]
		.filter(Boolean)
		.join('\n\n');
}

async function take($: Api, intent: ReadyIntent) {
	try {
		const [r] = (await execute($, [{ op: 'intent.claim', input: { intent: intent.id } }])) as [
			{ claim: { token: number; expires_at: string }; brief: Record<string, unknown> }
		];
		await update($, claim, () => ({
			intent: intent.id,
			name: intent.name,
			title: intent.title,
			token: r.claim.token,
			expiresAt: r.claim.expires_at
		}));
		$.ui.status(`maia: ${intent.name} claimed`);
		await refresh($);
		await $.prompt.submit({ text: briefPrompt(intent.name, r.brief) });
	} catch (e) {
		$.ui.toast(`Could not claim ${intent.name}: ${e instanceof Error ? e.message : e}`);
	}
}

async function release($: Api, why: string) {
	const held = await read($, claim);
	if (!held) return;
	await execute($, [
		{ op: 'intent.release', input: { intent: held.intent, token: held.token, why } }
	]).catch(() => {});
	await update($, claim, () => null);
	$.ui.status(undefined);
	await refresh($);
}

/**
 * Master session (I-12): asks Claude in this session to start a sub session for a delegated
 * intent. The sub session claims it through the maia MCP; its own maia mod then keeps it.
 */
async function dispatch($: Api, intent: ReadyIntent) {
	await $.prompt.submit({
		text: [
			`Dispatch ${intent.name} (${intent.title}): start a new Claude Code session for it in this project, in its own worktree, with this brief:`,
			`"Claim ${intent.name} with intent.claim through the maia MCP and read its brief. If it is still an idea, define it first: write the research and the goal, write its gates as real failing tests or metrics (gate.define, gate.activate, intent.require), add todos, and move it to defined. Then build it: one branch, one PR into main, trace records at checkpoints, todos ticked. The maia mod keeps the claim alive and records the PR."`,
			`Name the session after ${intent.name}. Tell me when it has started.`
		].join('\n\n')
	});
}

/** The `{ results }` body of an execute call, wherever the tool result carries its text block. */
function findResults(value: unknown, depth = 0): Result[] | null {
	if (depth > 6 || value == null) return null;
	if (typeof value === 'string') {
		if (!value.includes('"results"')) return null;
		try {
			const body = JSON.parse(value) as { results?: Result[] };
			return Array.isArray(body.results) ? body.results : null;
		} catch {
			return null;
		}
	}
	if (typeof value !== 'object') return null;
	for (const v of Object.values(value as Record<string, unknown>)) {
		const found = findResults(v, depth + 1);
		if (found) return found;
	}
	return null;
}

/** A claim the agent made itself through the MCP (a dispatched session) is kept like one from Take. */
async function noteClaims($: Api, calls: Call[], ran: unknown) {
	const results = findResults(ran);
	if (!results) return;
	for (const [i, r] of results.entries()) {
		const call = calls[i];
		if (!r.ok || !call) continue;
		if (call.op === 'intent.claim') {
			const got = r.result as {
				claim: { token: number; expires_at: string };
				brief: { id: string; name: string; title: string };
			};
			await update($, claim, () => ({
				intent: got.brief.id,
				name: got.brief.name,
				title: got.brief.title,
				token: got.claim.token,
				expiresAt: got.claim.expires_at
			}));
			$.ui.status(`maia: ${got.brief.name} claimed`);
		}
		if (call.op === 'intent.release') await update($, claim, () => null);
	}
}

/** Extends the lease and turns unread board messages into a prompt. Losing the lease drops the claim. */
async function keepAlive($: Api) {
	const held = await read($, claim);
	if (!held) return;
	try {
		const [beat, inbox] = (await execute($, [
			{ op: 'intent.heartbeat', input: { intent: held.intent, token: held.token } },
			{ op: 'intent.inbox', input: { intent: held.intent, token: held.token } }
		])) as [{ expires_at: string }, { messages: { body: string; sender: string }[] }];
		await update($, claim, (c) => (c ? { ...c, expiresAt: beat.expires_at } : c));
		if (inbox.messages.length)
			await $.prompt.submit({
				text: `Messages from the board for ${held.name}:\n\n${inbox.messages.map((m) => `- ${m.sender}: ${m.body}`).join('\n')}`
			});
	} catch {
		await update($, claim, () => null);
		$.ui.toast(`maia: the claim on ${held.name} was lost; take it again if you still work on it.`);
	}
}

export const register: Register = (on) => {
	on('session.start', async ($, e, next) => {
		// The mod brings its own maia MCP: installing the mod is the whole setup (sign-in on first use).
		const c = await $.mcp.connect('maia').catch(() => null);
		if (c?.isConnected) SERVER = c.server;
		await $.command.register({
			name: 'maia',
			description: 'Show the Maia City board: intents ready to build'
		});
		void refresh($);
		$.clock.every(POLL_MS, () => void refresh($));
		$.clock.every(HEARTBEAT_MS, () => void keepAlive($));
		return next(e);
	});

	on('command.run', { command: 'maia' }, async ($) => {
		await refresh($);
		await $.ui.open({ id: PANE, title: 'Maia City' });
		return { text: 'Maia City board opened.' };
	});

	on('turn.complete', async ($, e, next) => {
		const done = await next(e);
		await keepAlive($);
		return done;
	});

	on('tool.call', { tool: 'mcp__maia__execute' }, async ($, e, next) => {
		const ran = await next(e);
		const calls = ((e as unknown as { calls?: Call[] }).calls ?? []) as Call[];
		if (calls.some((c) => c.op === 'intent.claim' || c.op === 'intent.release'))
			await noteClaims($, calls, ran);
		return ran;
	}).catch(($, e, next) => next(e));

	// The PR an agent opens for the claimed intent goes onto the intent.
	on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
		const ran = await next(e);
		if (!/\bgh\s+pr\s+create\b/.test(e.command)) return ran;
		const held = await read($, claim);
		const pr = /github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)/.exec(JSON.stringify(ran))?.[1];
		if (!held || !pr) return ran;
		await execute($, [
			{ op: 'intent.update', input: { intent: held.intent, pr_number: Number(pr) } },
			{
				op: 'trace.append',
				input: {
					intent: held.intent,
					kind: 'tried',
					title: `PR #${pr} opened`,
					resources: [{ kind: 'pr', title: `PR #${pr}`, locator: pr }]
				}
			}
		]).catch((err: Error) => $.ui.toast(`maia: could not record PR #${pr}: ${err.message}`));
		return ran;
	});

	on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
		const { Box, Text, Button } = $.ui.resolve(e);
		const b = await read($, board);
		const held = await read($, claim);
		return (
			<Box flexDirection="column" gap={1}>
				{held ? (
					<Box flexDirection="column">
						<Text bold>Working on {held.name}</Text>
						<Text>{held.title}</Text>
						<Text dimColor>lease until {new Date(held.expiresAt).toLocaleTimeString()}</Text>
						<Button key="release" onPress={() => release($, 'Released from Claude Code')}>
							Release
						</Button>
					</Box>
				) : (
					<Text dimColor>No intent claimed in this session.</Text>
				)}
				<Text bold>Delegated to Claude</Text>
				{b.delegated.length === 0 && <Text dimColor>Nothing delegated.</Text>}
				{b.delegated.map((i) => (
					<Box flexDirection="column">
						<Text>
							{i.name} {i.title}
						</Text>
						<Button key={`dispatch-${i.name}`} onPress={() => dispatch($, i)}>
							{`Dispatch ${i.name}`}
						</Button>
					</Box>
				))}
				<Text bold>Ready to build</Text>
				{b.error && <Text color="red">{b.error}</Text>}
				{!b.error && b.ready.length === 0 && <Text dimColor>Nothing defined and unclaimed.</Text>}
				{b.ready.map((i) => (
					<Box flexDirection="column">
						<Text>
							{i.name} {i.title}
						</Text>
						{i.description && <Text dimColor>{i.description}</Text>}
						{!held && (
							<Button key={`take-${i.name}`} onPress={() => take($, i)}>
								{`Take ${i.name}`}
							</Button>
						)}
					</Box>
				))}
				<Button key="refresh" onPress={() => refresh($)}>
					Refresh
				</Button>
			</Box>
		);
	});
};
