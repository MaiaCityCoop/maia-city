// G (I-200) The maia mod reuses the session's live MCP connection. 2026-12-09: a fresh install
// asked for a second sign-in (plugin:maia:maia, the mod's own .mcp.json) while the account's
// Maia City connector to the same live MCP was already connected, and its hooks looked for a tool
// named mcp__maia__execute, which neither server has. So: the mod ships no MCP server, finds the
// live one among the session's tools by what its search answers (env "live"), never by name, runs
// every op there, and keeps a claim the agent makes through that server's execute tool.
import { expect, mock, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';

type F = (...a: any[]) => any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The desktop app registers the account's connector under its id; the CLI as claude.ai <name>. */
const LIVE = '444f583e-631d-49ea-85fe-5d4d4fef0339';
const text = (body: object) => ({ content: [{ type: 'text', text: JSON.stringify(body) }] });

test('the mod ships no MCP server and names no tool of its own', () => {
	expect(existsSync('mods/maia/.mcp.json')).toBe(false);
	const manifest = JSON.parse(readFileSync('mods/maia/.claude-plugin/plugin.json', 'utf8'));
	expect(manifest.mcpServers).toBeUndefined();
	for (const f of ['register.tsx', 'inbox.ts'])
		expect(readFileSync(`mods/maia/hooks/${f}`, 'utf8')).not.toContain('mcp__maia__');
});

test('ops go to the server that answers as live, and a claim made through it is kept alive', async () => {
	mock.module('claude-code', () => ({
		atom: (_: unknown, value: unknown) => ({ value }),
		read: async (_: unknown, a: { value: unknown }) => a.value,
		update: async (_: unknown, a: { value: unknown }, f: F) => void (a.value = f(a.value))
	}));
	mock.module('react/jsx-dev-runtime', () => ({ jsxDEV: () => null, Fragment: 'f' }));
	const hooks: Record<string, F> = {};
	(await import('../mods/maia/hooks/register?live' as string)).register(
		(event: string, a: object | F, b?: F) => {
			hooks[b ? `${event} ${JSON.stringify(a)}` : event] = b ?? (a as F);
			return { catch: () => {} };
		}
	);

	// Another Maia City server that answers as next, and a server with a search but no execute.
	const tools = [
		{ name: 'Read', mcp: false },
		{ name: 'mcp__maia-next__search', mcp: true },
		{ name: 'mcp__maia-next__execute', mcp: true },
		{ name: 'mcp__docs__search', mcp: true },
		{ name: `mcp__${LIVE}__search`, mcp: true },
		{ name: `mcp__${LIVE}__execute`, mcp: true }
	];
	const ran: { server: string; op: string; input?: Record<string, unknown> }[] = [];
	const connected: string[] = [];
	const every: Record<number, F> = {};
	const $ = {
		tool: { list: async () => tools },
		mcp: {
			connect: async (server: string) => {
				connected.push(server);
				return { isConnected: false, reason: 'unlisted', message: `${server} is not listed` };
			},
			call: async (server: string, tool: string, a: { calls?: { op: string; input?: any }[] }) => {
				if (tool === 'search')
					return text({ env: server === LIVE ? 'live' : 'next', operations: [] });
				const results = (a.calls ?? []).map((c) => {
					ran.push({ server, op: c.op, input: c.input });
					if (c.op === 'intent.queue') return { ok: true, result: { intents: [], pending: [] } };
					if (c.op === 'intent.heartbeat')
						return { ok: true, result: { expires_at: '2026-12-09T14:00:00Z' } };
					if (c.op === 'intent.inbox') return { ok: true, result: { messages: [] } };
					return { ok: true, result: {} };
				});
				return text({ results });
			}
		},
		session: { cwd: async () => '/w' },
		fs: { exists: async () => false },
		clock: { every: (ms: number, f: F) => void (every[ms] = f) },
		command: { register: async () => {} },
		ui: { status: () => {}, toast: () => {} },
		prompt: { submit: async () => {} }
	};
	await hooks['session.start']($, { cwd: '/w' }, (e: unknown) => e);
	await new Promise((r) => setTimeout(r, 50));
	expect(connected).toEqual([]);
	expect(ran.map((r) => r.op)).toContain('intent.queue');
	expect([...new Set(ran.map((r) => r.server))]).toEqual([LIVE]);

	// The agent claims I-7 itself, through the live server's execute tool.
	const claimed = {
		results: [
			{
				op: 'intent.claim',
				ok: true,
				result: {
					claim: { token: 9, expires_at: '2026-12-09T13:10:00Z' },
					brief: { id: 'i-7', name: 'I-7', title: 'Seven' }
				}
			}
		]
	};
	await hooks['tool.call'](
		$,
		{ tool: `mcp__${LIVE}__execute`, calls: [{ op: 'intent.claim', input: { intent: 'I-7' } }] },
		async () => ({ result: text(claimed) })
	);
	every[4 * 60_000]();
	await new Promise((r) => setTimeout(r, 50));
	const beat = ran.find((r) => r.op === 'intent.heartbeat');
	expect(beat).toEqual({
		server: LIVE,
		op: 'intent.heartbeat',
		input: { intent: 'i-7', token: 9 }
	});
});
