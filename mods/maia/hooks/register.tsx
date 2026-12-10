// Maia City inside Claude Code (I-31), for what nothing else carries yet (I-217): the brain's wake
// as context (I-100; live's rules reach a session through CLAUDE.md and rules.get, I-278), a cue on each prompt (I-109), the held claim kept
// alive with board messages delivered mid-turn (I-26). A session's files reach its intent through
// scripts/session-files.ts and artifact.from_branch (I-281). Cloud workers (cloud/worker.md) take, build and
// own delegated intents; the board is on the web; live links PRs by branch; a cloud task dreams.
// Everything goes through the live Maia City MCP the session already has (I-200, live.ts), so it
// needs no token or connection of its own.
import { atom, read, update } from 'claude-code';
import type { Register } from 'claude-code';

import type { HeldClaim } from '../types';
import { compacted, cue, newBrainSession, projectOf, wake } from './brain';
import { deliverInbox, type InboxStep } from './inbox';
import { executeTool, findLive, NO_LIVE } from './live';
/** I-200: the live Maia City MCP as this session connects it (live.ts); null until found. */
let SERVER: string | null = null;
/** I-214: the wake went out before the live server was found; the context is read again once it is. */
let OWED = false;
/** The session's folder, from session.start. */
let CWD = '';
const PANE = 'maia-board';
const HEARTBEAT_MS = 4 * 60_000;
/** I-214: while the wake is owed, how often to look for a connector that joined late. */
const FIND_MS = 60_000;

const claim = atom({ plugin: 'maia', key: 'claim' } as const, null as HeldClaim | null, {
	shape: 'claim-1'
});
/** I-100: what this conversation was shown from the shared brain, kept across compactions. */
const brain = newBrainSession();

/** This session's project, for the brain: its folder, a worktree counting as its repository. */
async function brainProject($: Api): Promise<string> {
	// no folder known: the brain falls back to no project
	return projectOf(CWD || (await $.session.cwd().catch(() => '')));
}

type Call = { op: string; input?: Record<string, unknown> };
type Result = { op: string; ok: boolean; result?: unknown; error?: string };

// The host's API types ship with Claude Code, not with this repository: the hook's $ is untyped here.
type Api = any;

/** The live server, found once it is connected; a connector can join after the session starts. */
async function live($: Api): Promise<string | null> {
	if (SERVER) return SERVER;
	SERVER = await findLive($);
	// I-214: the engine asks for the context once per conversation; when the connector joined after
	// that, the wake was owed, and the engine reads the context again now.
	if (SERVER && OWED) {
		OWED = false;
		$.ui.invalidate('prompt.context');
	}
	return SERVER;
}

/** Whether a tool call is the live server's execute (the agent's own call through it). */
async function isLive($: Api, tool: string): Promise<boolean> {
	if (!/^mcp__.+__execute$/.test(tool)) return false;
	const server = await live($);
	return server !== null && tool === executeTool(server);
}

/** Runs ops through the MCP's execute tool; returns each op's result or throws its error. */
async function execute($: Api, calls: Call[]): Promise<unknown[]> {
	if (!(await live($))) throw new Error(NO_LIVE);
	const res = await $.mcp.call(SERVER, 'execute', { calls }).catch((err: Error) => {
		SERVER = null; // the connection went away: the next call finds the live server again
		throw err;
	});
	const text: string = res.content.find((c: { type: string }) => c.type === 'text')?.text ?? '{}';
	let body: { results?: Result[] };
	try {
		body = JSON.parse(text);
	} catch {
		// I-162: the engine swaps a result over its tool-result limit for a note, still isError false.
		throw new Error(`${calls.map((c) => c.op).join(', ')} answered no JSON: ${text.slice(0, 120)}`);
	}
	const failed = body.results?.find((r) => !r.ok);
	if (res.isError || failed) throw new Error(failed?.error ?? 'maia MCP call failed');
	return (body.results ?? []).map((r) => r.result);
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

/** The agent's own claim or release through the live server (a dispatched session) is kept, so its lease and inbox are too. */
async function keepClaims($: Api, calls: Call[], ran: unknown) {
	if (!calls.some((c) => c.op === 'intent.claim' || c.op === 'intent.release')) return;
	await noteClaims($, calls, ran).catch((err: Error) =>
		$.ui.toast(`maia: could not keep the claim: ${err.message}`)
	);
}

/** A claim the agent made itself through the MCP is kept for the heartbeat, the inbox and session files. */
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
		CWD = (e as unknown as { cwd?: string }).cwd ?? '';
		await $.command.register({
			name: 'maia',
			description: 'Show the intent this session holds'
		});
		$.clock.every(HEARTBEAT_MS, () => void keepAlive($));
		$.clock.every(FIND_MS, () => void (OWED && live($)));
		return next(e);
	});

	// I-100, I-214: the wake packet rides as a context block on the first request and again after
	// each compaction (the engine asks again then). It is silent while missing. With no live server
	// yet it is owed, and live() has the engine read the context again once the server is found.
	// Live's rules are not carried here: CLAUDE.md has the session read them with rules.get (I-278).
	on('prompt.context', async ($, e, next) => {
		const r = await next(e);
		if (!(await live($))) {
			OWED = true;
			return r;
		}
		const exec = (calls: Call[]) => execute($, calls);
		// no wake: the session starts without the brain, never blocked by it
		const text = await wake(exec, brain, await brainProject($)).catch(() => null);
		return text ? { ...r, blocks: [...r.blocks, { name: 'maiaBrain', text }] } : r;
	});

	// I-100: after a compaction the model no longer holds what it was cued.
	on('session.compact', async ($, e, next) => {
		const r = await next(e);
		if (!e.agentId && !('skip' in r && r.skip)) compacted(brain);
		return r;
	});

	// I-217: the board is on the web; the pane shows the held claim.
	on('command.run', { command: 'maia' }, async ($) => {
		await $.ui.open({ id: PANE, title: 'Maia City' });
		return { text: 'Maia City pane opened.' };
	});

	// One hook per event and matcher: Claude Code refuses the whole module otherwise (I-152).
	on('prompt.submit', async ($, e, next) => {
		if (e.command || e.isMeta) return next(e);
		// I-100: a person's prompt may carry up to three lines from memory; usually nothing.
		const project = await brainProject($);
		// a cue is optional; without one the prompt goes as typed
		const line = await cue((calls) => execute($, calls), brain, project, e.text).catch(() => null);
		return next(line ? { ...e, context: [...(e.context ?? []), line] } : e);
	});

	on('turn.complete', async ($, e, next) => {
		const done = await next(e);
		await keepAlive($);
		return done;
	});

	on('tool.call', async ($, e, next) => {
		const ran = await next(e);
		const step = e as unknown as InboxStep;
		if (await isLive($, step.tool)) await keepClaims($, step.calls ?? [], ran);
		// I-26: a board message reaches the agent within one step, on the next tool result, mid-turn.
		try {
			return await deliverInbox(
				(calls) => execute($, calls),
				await read($, claim),
				e as unknown as InboxStep,
				ran
			);
		} catch {
			return ran;
		}
	});

	on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
		const { Box, Text } = $.ui.resolve(e);
		const held = await read($, claim);
		return (
			<Box flexDirection="column" gap={1}>
				{held ? (
					<Box flexDirection="column">
						<Text bold>Working on {held.name}</Text>
						<Text>{held.title}</Text>
						<Text dimColor>lease until {new Date(held.expiresAt).toLocaleTimeString()}</Text>
					</Box>
				) : (
					<Text dimColor>No intent claimed in this session.</Text>
				)}
			</Box>
		);
	});
};
