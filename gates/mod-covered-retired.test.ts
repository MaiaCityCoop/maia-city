// I-217: the maia mod keeps only what nothing else carries yet. Cloud workers fired by live (I-215,
// cloud/worker.md) take delegated intents, own them until merged and open their PRs through
// scripts/pr.ts, which live links by branch (I-204); the board on the web shows the queue; the
// 'Maia dreaming' cloud task dreams through the connector (brain.dream_claim, claude_only). So the
// mod's local worker loop, the board in its pane (Take, the queue), its PR recording, its per-turn trace notes
// and its dreaming are gone. I-278: live's rules reach a session through CLAUDE.md and rules.get.
// I-279: live's MCP briefs every session from the shared brain itself (the wake on connect and in
// rules.get, a cue on intent.claim), so the mod's wake and cue are gone too, and with them every
// context block. What stays: the held claim's heartbeat and inbox (I-26) and session files with
// their switch in the /maia pane (I-54).
import { expect, mock, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const MOD = 'mods/maia';
const src = () => readFileSync(`${MOD}/hooks/register.tsx`, 'utf8');

test('the worker loop, the board view, the owner loop and the dream brief are gone', () => {
	for (const f of ['board.ts', 'own.ts', 'dream.ts'])
		expect(existsSync(`${MOD}/hooks/${f}`), `${f} is still in the mod`).toBe(false);
	const s = src();
	expect(s).not.toMatch(/maia-worker|maia worker/i);
	expect(s).not.toMatch(/function (tick|workerTick|ownTick|take|refresh|reportTurn)\b/);
	expect(s).not.toContain("'intent.queue'");
	expect(s).not.toContain("'intent.pr_status'");
});

test('the pane keeps only the held claim and the session-files switch: the board lives on the web', () => {
	const s = src();
	expect(s).not.toMatch(/Take |Delegated to Claude|Ready to build|Refresh/);
	expect(s).toMatch(/key="media"/);
	const types = readFileSync(`${MOD}/types/index.d.ts`, 'utf8');
	expect(types).not.toMatch(/BoardState|WorkerState|ReadyIntent|board:|worker:/);
});

test('the mod neither records PRs nor writes trace notes: live links PRs by branch', () => {
	const s = src();
	expect(s).not.toContain("'trace.append'");
	expect(s).not.toMatch(/pr_number/);
	expect(s).not.toMatch(/tool: 'Bash'/);
});

test('only the cloud task dreams: nothing in the mod asks for a dream', () => {
	for (const f of readdirSync(`${MOD}/hooks`))
		expect(readFileSync(`${MOD}/hooks/${f}`, 'utf8'), f).not.toMatch(/dream_claim|dreamTick/);
});

test('what nothing else carries yet stays: heartbeat, inbox, session files; no rules, wake or cue', () => {
	const s = src();
	expect(s).not.toMatch(
		/prompt\.context|maiaBrain|RULES_BLOCK|from '\.\/brain'|\bcue\(|session\.compact/
	);
	expect(existsSync(`${MOD}/hooks/brain.ts`)).toBe(false);
	expect(s).toMatch(/'intent\.heartbeat'/);
	expect(s).toMatch(/deliverInbox\(/);
	expect(s).toMatch(/attachMedia\(/);
	expect(s).toMatch(/tool: 'SendUserFile'/);
});

type F = (...a: any[]) => any;

test('run for real: no board poll, no PR hook, no dream, no turn note; the claim is still kept alive', async () => {
	mock.module('claude-code', () => ({
		atom: (_: unknown, value: unknown) => ({ value }),
		read: async (_: unknown, a: { value: unknown }) => a.value,
		update: async (_: unknown, a: { value: unknown }, f: F) => void (a.value = f(a.value))
	}));
	mock.module('react/jsx-dev-runtime', () => ({ jsxDEV: () => null, Fragment: 'f' }));
	const hooks: Record<string, F> = {};
	(await import('../mods/maia/hooks/register?retired' as string)).register(
		(event: string, a: object | F, b?: F) => {
			hooks[b ? `${event} ${JSON.stringify(a)}` : event] = b ?? (a as F);
			return { catch: () => {} };
		}
	);
	expect(Object.keys(hooks)).not.toContain('tool.call {"tool":"Bash"}');

	const ops: string[] = [];
	const every: F[] = [];
	const text = (body: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(body) }] });
	const $ = {
		tool: { list: async () => [{ name: 'mcp__live__search' }, { name: 'mcp__live__execute' }] },
		mcp: {
			call: async (_: string, tool: string, a: { calls?: { op: string }[] }) => {
				if (tool === 'search') return text({ env: 'live', operations: [] });
				const results = (a.calls ?? []).map((c) => {
					ops.push(c.op);
					if (c.op === 'intent.heartbeat')
						return { ok: true, result: { expires_at: '2026-12-10T10:00:00Z' } };
					if (c.op === 'intent.inbox') return { ok: true, result: { messages: [] } };
					return { ok: true, result: {} };
				});
				return text({ results });
			}
		},
		session: { cwd: async () => '/w' },
		fs: { exists: async () => true },
		clock: { every: (_: number, f: F) => void every.push(f) },
		command: { register: async () => {} },
		ui: { status: () => {}, toast: () => {}, invalidate: () => {} },
		prompt: { submit: async () => {} }
	};
	await hooks['session.start']($, { cwd: '/w' }, (e: unknown) => e);
	await hooks['prompt.submit']($, { text: 'maia worker' }, async (e: unknown) => e);
	const claimed = {
		results: [
			{
				op: 'intent.claim',
				ok: true,
				result: {
					claim: { token: 4, expires_at: '2026-12-10T09:30:00Z' },
					brief: { id: 'i-217', name: 'I-217', title: 'Retire' }
				}
			}
		]
	};
	await hooks['tool.call'](
		$,
		{ tool: 'mcp__live__execute', calls: [{ op: 'intent.claim' }] },
		async () => ({ result: text(claimed) })
	);
	for (const f of every) f();
	await hooks['turn.complete']($, { answer: 'Done a step.' }, async (e: unknown) => e);
	await new Promise((r) => setTimeout(r, 30));
	expect(ops).toContain('intent.heartbeat');
	for (const gone of ['intent.queue', 'intent.pr_status', 'brain.dream_claim', 'trace.append'])
		expect(ops).not.toContain(gone);
});
