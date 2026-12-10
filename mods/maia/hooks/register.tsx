// Maia City inside Claude Code (I-31), for what nothing else carries yet (I-217): live's rules and
// the brain's wake as context (I-214, I-100), a cue on each prompt (I-109), the held claim kept
// alive with board messages delivered mid-turn (I-26), and the session's images, sent files and
// published artifacts put on the held intent (I-54). Cloud workers (cloud/worker.md) take, build and
// own delegated intents; the board is on the web; live links PRs by branch; a cloud task dreams.
// Everything goes through the live Maia City MCP the session already has (I-200, live.ts), so it
// needs no token or connection of its own, and no bytes pass through the model.
import { atom, read, update } from 'claude-code';
import type { Register } from 'claude-code';

import type { HeldClaim, MediaState } from '../types';
import { compacted, cue, newBrainSession, projectOf, wake } from './brain';
import { deliverInbox, type InboxStep } from './inbox';
import { executeTool, findLive, NO_LIVE } from './live';
import { rules, RULES_BLOCK } from './rules';
import {
	MAX_MEDIA,
	artifactLinks,
	attachMedia,
	findImages,
	mediaTypeOf,
	type MediaItem
} from './media';

/** I-200: the live Maia City MCP as this session connects it (live.ts); null until found. */
let SERVER: string | null = null;
/** I-214: the context went out before the live server was found; it is read again once it is. */
let OWED = false;
/** The session's folder, from session.start. */
let CWD = '';
const PANE = 'maia-board';
const HEARTBEAT_MS = 4 * 60_000;
/** I-214: while the rules and the wake are owed, how often to look for a connector that joined late. */
const FIND_MS = 60_000;

const claim = atom({ plugin: 'maia', key: 'claim' } as const, null as HeldClaim | null, {
	shape: 'claim-1'
});
/** I-54: the visible switch for session files; on until the person turns it off. */
const media = atom({ plugin: 'maia', key: 'media' } as const, { on: true } as MediaState, {
	shape: 'media-1'
});
/** I-100: what this conversation was shown from the shared brain, kept across compactions. */
const brain = newBrainSession();

/** This session's project, for the brain: its folder, a worktree counting as its repository. */
async function brainProject($: Api): Promise<string> {
	// no folder known: the brain falls back to no project
	return projectOf(CWD || (await $.session.cwd().catch(() => '')));
}

/** Bytes and links this session already put on an intent: each goes up once. */
const sent = new Set<string>();

type Call = { op: string; input?: Record<string, unknown> };
type Result = { op: string; ok: boolean; result?: unknown; error?: string };

// The host's API types ship with Claude Code, not with this repository: the hook's $ is untyped here.
type Api = any;

/** The live server, found once it is connected; a connector can join after the session starts. */
async function live($: Api): Promise<string | null> {
	if (SERVER) return SERVER;
	SERVER = await findLive($);
	// I-214: the engine asks for the context once per conversation; when the connector joined after
	// that, the rules and the wake were owed, and the engine reads the context again now.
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

/** Puts items on the held intent (switch on), and says what happened in a toast. */
async function attach($: Api, items: MediaItem[]) {
	if (!items.length) return;
	const held = await read($, claim);
	const out = await attachMedia(
		(calls) => execute($, calls),
		held,
		(await read($, media)).on,
		items,
		sent
	);
	if (out.attached) $.ui.toast(`maia: ${out.attached} file(s) put on ${held?.name}`);
	if (out.skipped.length)
		$.ui.toast(`maia: over 5 MB, not put on ${held?.name}: ${out.skipped.join(', ')}`);
}

/** A published artifact's link on the held intent, once per link. */
async function attachLinks($: Api, urls: string[]) {
	const held = await read($, claim);
	if (!held || !(await read($, media)).on) return;
	for (const url of urls.filter((u) => !sent.has(u))) {
		sent.add(url);
		await execute($, [
			{ op: 'artifact.add', input: { intent: held.intent, kind: 'doc', title: 'Artifact', url } }
		]);
		$.ui.toast(`maia: artifact linked on ${held.name}`);
	}
}

/** The whole of a pasted item's bytes, read while its submission is in flight. */
async function pasted(
	$: Api,
	id: string
): Promise<{ base64: string; mediaType: string; size?: number } | null> {
	let base64 = '';
	let mediaType = '';
	let offset: number | undefined = 0;
	while (offset !== undefined) {
		const m: { base64?: string; mediaType: string; size: number; next?: number } =
			await $.prompt.media({ id, offset });
		if (!m.base64) return null;
		// Too large for live: keep only its size, so the toast names it.
		if (m.size > MAX_MEDIA) return { base64: '', mediaType: m.mediaType, size: m.size };
		base64 += m.base64;
		mediaType = m.mediaType;
		offset = m.next;
	}
	return { base64, mediaType };
}

/** A file Claude sent the user, as an item; one too large keeps its name so the toast says so. */
async function sentFile($: Api, path: string): Promise<MediaItem | null> {
	const title = path.split('/').pop() ?? path;
	const { size } = await $.fs.stat(path);
	const mediaType = mediaTypeOf(path);
	if (size > MAX_MEDIA) return { base64: '', mediaType, title, size };
	const { base64 } = await $.fs.read(path, { as: 'bytes' });
	return { base64, mediaType, title };
}

/**
 * I-54: pasted images go on the held intent. The bytes are read while the prompt is in flight and
 * uploaded after, so the prompt is not held up.
 */
async function keepPasted(
	$: Api,
	attachments: readonly { id?: string; type: string; filename?: string }[]
) {
	const ids = attachments.filter((a) => a.id && a.type !== 'audio');
	if (!ids.length || !(await read($, claim)) || !(await read($, media)).on) return;
	const items: MediaItem[] = [];
	for (const a of ids) {
		// a paste that cannot be read is left off the intent
		const got = await pasted($, a.id!).catch(() => null);
		if (got) items.push({ ...got, title: a.filename ?? `Pasted ${a.type}` });
	}
	void attach($, items).catch((err: Error) => $.ui.toast(`maia: upload failed: ${err.message}`));
}

/** I-54: screenshots in a tool's result and artifacts it published go on the held intent. */
function keepShown($: Api, tool: string, ran: unknown) {
	if ('deny' in (ran as object)) return;
	const shots = findImages(ran).map((i) => ({ ...i, title: `Screenshot from ${tool}` }));
	const links = artifactLinks(tool, ran);
	void attach($, shots)
		.then(() => attachLinks($, links))
		.catch((err: Error) => $.ui.toast(`maia: upload failed: ${err.message}`));
}

export const register: Register = (on) => {
	on('session.start', async ($, e, next) => {
		CWD = (e as unknown as { cwd?: string }).cwd ?? '';
		await $.command.register({
			name: 'maia',
			description: 'Show the intent this session holds and the session-files switch'
		});
		$.clock.every(HEARTBEAT_MS, () => void keepAlive($));
		$.clock.every(FIND_MS, () => void (OWED && live($)));
		return next(e);
	});

	// I-100, I-214: live's rules and the wake packet ride as context blocks on the first request and
	// again after each compaction (the engine asks again then), so a client that drops the MCP's
	// instructions still has the rules. Each is silent while missing. With no live server yet both
	// are owed, and live() has the engine read the context again once the server is found.
	on('prompt.context', async ($, e, next) => {
		const r = await next(e);
		if (!(await live($))) {
			OWED = true;
			return r;
		}
		const exec = (calls: Call[]) => execute($, calls);
		const project = await brainProject($);
		const [law, text] = await Promise.all([
			rules(exec),
			// no wake: the session starts without the brain, never blocked by it
			wake(exec, brain, project).catch(() => null)
		]);
		const blocks = [
			...(law ? [{ name: RULES_BLOCK, text: law }] : []),
			...(text ? [{ name: 'maiaBrain', text }] : [])
		];
		return blocks.length ? { ...r, blocks: [...r.blocks, ...blocks] } : r;
	});

	// I-100: after a compaction the model no longer holds what it was cued.
	on('session.compact', async ($, e, next) => {
		const r = await next(e);
		if (!e.agentId && !('skip' in r && r.skip)) compacted(brain);
		return r;
	});

	// I-217: the board is on the web; the pane keeps the held claim and the session-files switch (I-54).
	on('command.run', { command: 'maia' }, async ($) => {
		await $.ui.open({ id: PANE, title: 'Maia City' });
		return { text: 'Maia City pane opened.' };
	});

	// One hook per event and matcher: Claude Code refuses the whole module otherwise (I-152).
	on('prompt.submit', async ($, e, next) => {
		await keepPasted($, e.attachments ?? []);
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
		else keepShown($, step.tool, ran);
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

	// I-54: files Claude sends the user (SendUserFile) go on the held intent too.
	on('tool.call', { tool: 'SendUserFile' }, async ($, e, next) => {
		const ran = await next(e);
		const files = (e as unknown as { files?: string[] }).files ?? [];
		if (!files.length || !(await read($, claim)) || !(await read($, media)).on) return ran;
		// a sent file that cannot be read is left off the intent
		void Promise.all(files.map((f) => sentFile($, f).catch(() => null)))
			.then((items) =>
				attach(
					$,
					items.filter((i): i is MediaItem => i !== null)
				)
			)
			.catch((err: Error) => $.ui.toast(`maia: upload failed: ${err.message}`));
		return ran;
	}).catch(($, e, next) => next(e));

	on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
		const { Box, Text, Button } = $.ui.resolve(e);
		const held = await read($, claim);
		const m = await read($, media);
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
				<Text dimColor>
					Session files: pasted images, screenshots, sent files and artifacts go on the claimed
					intent.
				</Text>
				<Button key="media" onPress={() => update($, media, (x) => ({ on: !x.on }))}>
					{m.on ? 'Session files: on' : 'Session files: off'}
				</Button>
			</Box>
		);
	});
};
