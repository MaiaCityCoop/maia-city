// Maia City inside Claude Code (I-31). The board is the source of work: this mod lists the
// intents ready to build, takes one for this session (intent.claim: a lease with a fencing
// token), keeps the lease alive every turn, delivers board messages (intent.inbox) after
// every tool call as context (I-26) and between turns as prompts, records the PR on the intent
// its title or branch names when an agent opens it (scripts/pr.ts, I-124), keeps a worker on it until merged (I-64), and puts the session's images, sent files and published artifacts on
// the held intent as artifacts (I-54). Everything goes through the live Maia City MCP the session
// already has (I-200, live.ts), so it needs no token or connection of its own, and no bytes pass
// through the model.
import { atom, read, update } from 'claude-code';
import type { Register } from 'claude-code';

import type { BoardState, HeldClaim, MediaState, ReadyIntent, WorkerState } from '../types';
import { boardOf, type Queue } from './board';
import { compacted, cue, newBrainSession, projectOf, wake } from './brain';
import { DREAM_EVERY_MS, dreamBrief, type DreamClaim } from './dream';
import { deliverInbox, type InboxStep } from './inbox';
import { executeTool, findLive, NO_LIVE } from './live';
import { rules, RULES_BLOCK } from './rules';
import { namesIntent, opensPr, ownerStep, type PrFacts } from './own';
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
const POLL_MS = 60_000;
const HEARTBEAT_MS = 4 * 60_000;

const board = atom(
	{ plugin: 'maia', key: 'board' } as const,
	{ ready: [], delegated: [], error: null, checkedAt: null } as BoardState,
	{ shape: 'board-2' }
);
/** I-12: a worker session takes delegated intents by itself, one at a time. */
const worker = atom({ plugin: 'maia', key: 'worker' } as const, { on: false } as WorkerState, {
	shape: 'worker-1'
});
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

/** I-162: the board comes from intent.queue, never 'intent.list', which outgrew the engine's tool-result limit. */
async function refresh($: Api) {
	try {
		const [q] = (await execute($, [{ op: 'intent.queue' }])) as [Queue];
		const was = (await read($, board)).error;
		await update($, board, () => ({
			...boardOf(q.intents, q.pending),
			error: null,
			checkedAt: new Date().toISOString()
		}));
		if (was) {
			const held = await read($, claim);
			$.ui.status(held ? `maia: ${held.name} claimed` : undefined);
		}
	} catch (e) {
		// I-162: a board that cannot be read is said where the person looks, not kept in the pane.
		const error = e instanceof Error ? e.message : String(e);
		await update($, board, (b) => ({ ...b, error }));
		$.ui.status(`maia: board unreadable: ${error.slice(0, 80)}`);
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
		// the lease lapses on its own when live cannot be told
	]).catch(() => {});
	await update($, claim, () => null);
	$.ui.status(undefined);
	await refresh($);
}

/** The brief a worker gives itself for the intent it just claimed. */
function workBrief(name: string, brief: Record<string, unknown>) {
	return [
		`You are a Maia City worker and have claimed ${name}: ${brief.title}. Do it now, without asking.`,
		brief.state === 'idea'
			? `It is still an idea: define it first through the maia MCP. Read it with intent.get ${name}, write the research and the goal (intent.update; the goal needs a non-empty ## First principles section: what it cuts, unifies and rebuilds from verified ground, and a ## Touches section listing the files it will touch; read intent.overlaps and name any intent it overlaps), write its gates as real tests or metrics that fail on main today (gate.define with the intent: the judge activates them when its PR merges), add todos (todo.add), and move it to defined (intent.move).`
			: `It is defined: read it with intent.get ${name} (goal, gates, todos).`,
		`Then build it: a branch from origin/main in this worktree, the code until its gates pass locally, lint, typecheck and tests, set the intent's branch (intent.update branch: only a PR from that branch is linked to a claimed intent, I-204), push the branch, and open one PR into main with \`bun scripts/pr.ts --title "... (${name})" --body-file <file>\`: it opens the PR as avenMAIA, the GitHub App (I-124). Never create the PR with gh yourself: that makes the person the author. Write trace records at checkpoints and tick todos as you go.`,
		`Name ${name} in the PR title, e.g. "... (${name})": the maia mod records the PR on the intent it names. You own ${name} until its PR is merged: the mod hands a merge conflict or a red check back to you as work, and once it is merged it releases the claim and gives you the next intent. Never merge it yourself.`
	].join('\n\n');
}

/** One tick at a time: the clock and a finished turn may ask together, and one claim is wanted. */
let ticking = false;

async function workerTick($: Api) {
	if (ticking) return;
	ticking = true;
	try {
		await tick($);
	} finally {
		ticking = false;
	}
}

/** True while the intent's ## Touches overlap work that is being built (I-62, I-152). */
async function touchesWorkInFlight($: Api, id: string) {
	const [r] = (await execute($, [{ op: 'intent.overlaps', input: { intent: id } }]).catch(() => [
		null
	])) as [{ overlaps?: { state: string }[] } | null];
	return !!r?.overlaps?.some((o) => o.state === 'working');
}

/** A free worker claims the next intent delegated to Claude and starts on it. */
async function tick($: Api): Promise<void> {
	// A '.maia-worker' file in the session's folder makes it a worker, however it was started.
	if (!(await read($, worker)).on) {
		// a folder that cannot be read is not a worker
		const marked = CWD ? await $.fs.exists(`${CWD}/.maia-worker`).catch(() => false) : false;
		if (marked) await update($, worker, () => ({ on: true }));
	}
	const w = await read($, worker);
	if (!w.on) return;
	const held = await read($, claim);
	if (held) return ownTick($, held);
	await refresh($);
	for (const i of (await read($, board)).delegated) {
		if (await touchesWorkInFlight($, i.id)) continue;
		try {
			const [r] = (await execute($, [{ op: 'intent.claim', input: { intent: i.id } }])) as [
				{ claim: { token: number; expires_at: string }; brief: Record<string, unknown> }
			];
			await update($, claim, () => ({
				intent: i.id,
				name: i.name,
				title: i.title,
				token: r.claim.token,
				expiresAt: r.claim.expires_at
			}));
			$.ui.status(`maia worker: ${i.name}`);
			await $.prompt.submit({ text: workBrief(i.name, r.brief) });
			return;
		} catch {
			// Another worker took it first: try the next one.
		}
	}
}

/** When this session last asked for a dream: the brain decides, this only keeps it from asking often. */
let askedDream = 0;

/** I-123: after a turn, a session holding no intent asks for a due dream and, if one is, dreams. */
async function dreamTick($: Api) {
	if (Date.now() - askedDream < DREAM_EVERY_MS / 4 || (await read($, claim))) return;
	askedDream = Date.now();
	const [r] = (await execute($, [{ op: 'brain.dream_claim', input: {} }]).catch(() => [null])) as [
		(DreamClaim & { due: boolean }) | null
	];
	if (r?.due) await $.prompt.submit({ text: dreamBrief(r) });
}

/** The reason the held intent's PR was last handed back, so each new reason is sent once. */
let handedBack: string | null = null;

/** I-64: the worker owns its intent until the PR is merged; conflicts and red checks come back as work. */
async function ownTick($: Api, held: HeldClaim): Promise<void> {
	const [q, status] = (await execute($, [
		{ op: 'intent.queue', input: { intent: held.intent } },
		{ op: 'intent.pr_status' }
	]).catch(() => [null, null])) as [Queue | null, Record<string, PrFacts> | null];
	if (!q) return;
	const intent = q.held;
	const step = intent
		? ownerStep(
				held,
				{ state: intent.state, pr_number: intent.pr_number ?? null },
				status?.[held.intent],
				handedBack
			)
		: ({ do: 'release', why: `${held.name} is gone` } as const);
	if (step.do === 'wait') return;
	if (step.do === 'release') {
		handedBack = null;
		await release($, step.why);
		return tick($);
	}
	handedBack = step.reason;
	await $.prompt.submit({ text: step.prompt });
}

/** Progress for the board (and avenMAIA): one trace record per finished turn on the claimed intent. */
async function reportTurn($: Api, answer: string) {
	const held = await read($, claim);
	if (!held || !answer.trim()) return;
	const line = answer.replace(/\s+/g, ' ').trim();
	await execute($, [
		{
			op: 'trace.append',
			input: {
				intent: held.intent,
				kind: 'note',
				title: `Worker: ${line.slice(0, 180)}`,
				summary: answer.slice(0, 7000)
			}
		}
		// a progress note that does not reach live never blocks the session
	]).catch(() => {});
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

/** The agent's own claim or release through the live server (a dispatched session) is kept like Take's. */
async function keepClaims($: Api, calls: Call[], ran: unknown) {
	if (!calls.some((c) => c.op === 'intent.claim' || c.op === 'intent.release')) return;
	await noteClaims($, calls, ran).catch((err: Error) =>
		$.ui.toast(`maia: could not keep the claim: ${err.message}`)
	);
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

/** The first message 'maia worker' makes this session a worker; Claude never sees it. */
async function becomeWorker($: Api) {
	await update($, worker, () => ({ on: true }));
	$.ui.status('maia worker: waiting for delegated intents');
	void workerTick($);
	return {
		drop: 'This session is now a Maia City worker: it takes intents delegated to Claude by itself.'
	};
}

export const register: Register = (on) => {
	on('session.start', async ($, e, next) => {
		CWD = (e as unknown as { cwd?: string }).cwd ?? '';
		await $.command.register({
			name: 'maia',
			description: 'Show the Maia City board: intents ready to build'
		});
		void refresh($).then(() => workerTick($));
		$.clock.every(POLL_MS, () => void refresh($).then(() => workerTick($)));
		$.clock.every(HEARTBEAT_MS, () => void keepAlive($));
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

	on('command.run', { command: 'maia' }, async ($) => {
		await refresh($);
		await $.ui.open({ id: PANE, title: 'Maia City' });
		return { text: 'Maia City board opened.' };
	});

	// One hook per event and matcher: Claude Code refuses the whole module otherwise (I-152).
	on('prompt.submit', async ($, e, next) => {
		if (/^\s*maia worker\s*$/i.test(e.text)) return becomeWorker($);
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
		const answer = (e as unknown as { answer?: string }).answer ?? '';
		await reportTurn($, answer);
		await keepAlive($);
		void workerTick($).then(() => dreamTick($));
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

	// The PR an agent opens for the claimed intent goes onto the intent.
	on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
		const ran = await next(e);
		if (!opensPr(e.command)) return ran;
		const held = await read($, claim);
		const pr = /github\.com\/[\w.-]+\/[\w.-]+\/pull\/(\d+)/.exec(JSON.stringify(ran))?.[1];
		if (!held || !pr || !namesIntent(e.command, held.name)) return ran;
		await execute($, [
			{ op: 'intent.update', input: { intent: held.intent, pr_number: Number(pr) } },
			{
				op: 'trace.append',
				input: {
					intent: held.intent,
					kind: 'tried',
					title: `PR #${pr} opened`
				}
			}
		]).catch((err: Error) => $.ui.toast(`maia: could not record PR #${pr}: ${err.message}`));
		// I-64: the claim stays until the PR is merged (ownTick); a new PR starts with a clean slate.
		handedBack = null;
		return ran;
	});

	on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
		const { Box, Text, Button } = $.ui.resolve(e);
		const b = await read($, board);
		const held = await read($, claim);
		const w = await read($, worker);
		const m = await read($, media);
		return (
			<Box flexDirection="column" gap={1}>
				{w.on && <Text color="green">Worker: takes intents delegated to Claude by itself.</Text>}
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
					<Text>
						{i.name} {i.title}
					</Text>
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
				<Text dimColor>
					Session files: pasted images, screenshots, sent files and artifacts go on the claimed
					intent.
				</Text>
				<Button key="media" onPress={() => update($, media, (x) => ({ on: !x.on }))}>
					{m.on ? 'Session files: on' : 'Session files: off'}
				</Button>
				<Button key="refresh" onPress={() => refresh($)}>
					Refresh
				</Button>
			</Box>
		);
	});
};
