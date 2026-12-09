// G (I-214) Every session reads live's rules and its brief, even through a claude.ai connector.
// 2026-12-09, desktop app: the Maia City connector's MCP instructions (the rules) never reached the
// model (no mcp_instructions_delta for any claude.ai connector), and the mod asked for its wake
// once, at 13:43:43, before the connector's tools were listed (13:43:50): it found no live server,
// and the session went without rules and brief. So: rules.get answers the text the MCP sends on
// connect; the real mod hands it over as a context block beside the wake; and when the live server
// joins after the first request, the mod has the engine read the context again, once.
import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import type { User } from '../api/identity';
import { activeGate } from '../test/helpers/active-gate';

mock.module('claude-code', () => ({
	atom: (_key: unknown, value: unknown) => ({ value }),
	read: async (_$: unknown, a: { value: unknown }) => a.value,
	update: async () => {}
}));
mock.module('react/jsx-dev-runtime', () => ({ jsxDEV: () => null, Fragment: 'fragment' }));

type Hook = (...a: any[]) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const hooks: Record<string, Hook> = {};
const agent: User = {
	id: 'u-rules',
	name: 'Ada',
	role: 'admin',
	liveRole: 'admin',
	agent: true,
	session: 'mcp-rules-1'
};
let run: (name: string, input: object) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let build: () => Promise<string>;
let stop = async () => {};

/** The desktop app lists the account's connector under its id, and only once it has joined. */
const LIVE = '444f583e-631d-49ea-85fe-5d4d4fef0339';
let tools: { name: string; mcp: boolean }[] = [{ name: 'Read', mcp: false }];
const invalidated: string[] = [];
const every: Record<number, () => unknown> = {};
const text = (body: object) => ({ content: [{ type: 'text', text: JSON.stringify(body) }] });

/** What Claude Code hands the mod: the session's tools and MCP, its folder, a clock and the UI. */
const $ = new Proxy(
	{
		tool: { list: async () => tools },
		mcp: {
			call: async (
				_server: string,
				tool: string,
				a: { calls?: { op: string; input?: object }[] }
			) => {
				if (tool === 'search') return text({ env: 'live', operations: [] });
				const results = [];
				for (const c of a.calls ?? []) {
					try {
						results.push({ op: c.op, ok: true, result: await run(c.op, c.input ?? {}) });
					} catch (e) {
						results.push({ op: c.op, ok: false, error: (e as Error).message });
						break;
					}
				}
				return { ...text({ results }), isError: false };
			}
		},
		session: { cwd: async () => '/Users/ada/dev/maia.city' },
		clock: { every: (ms: number, f: () => unknown) => void (every[ms] = f) },
		ui: {
			status: () => {},
			toast: () => {},
			invalidate: (event: string) => void invalidated.push(event)
		}
	} as Record<string, unknown>,
	{ get: (t, k: string) => t[k] ?? new Proxy({}, { get: () => async () => {} }) }
);

const settle = () => new Promise((r) => setTimeout(r, 50));
const context = async () =>
	(await hooks['prompt.context']($, { blocks: [] }, async (e: object) => e)) as {
		blocks: { name: string; text: string }[];
	};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-rules-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input) => ops.runOp(name, input, agent);
	const { getAdapters } = await import('../api/adapters');
	const { buildInstructions } = await import('../api/instructions');
	build = () => buildInstructions(getAdapters(), agent);
	// A fresh copy of the mod: its live server and what it owes are its own module's state.
	const mod = '../mods/maia/hooks/register?rules';
	(await import(mod)).register((event: string, a: object | Hook, b?: Hook) => {
		hooks[b ? `${event} ${JSON.stringify(a)}` : event] = b ?? (a as Hook);
		return { catch: () => {} };
	});
});
afterAll(() => stop());

test('rules.get answers the text the MCP sends on connect, guidelines in full', async () => {
	await activeGate(agent, {
		title: 'Seeded guideline',
		description: 'A guideline every session works by.',
		runner: 'review',
		strength: 'guideline',
		scope: 'global',
		spec: { path: 'gates/seeded-guideline.md' },
		rule: '== 1',
		source: {
			base64: Buffer.from('# Seeded guideline\n\n- Ask before merging.\n').toString('base64')
		}
	});
	const { text: rules } = (await run('rules.get', {})) as { text: string };
	expect(rules).toBe(await build());
	expect(rules.startsWith('# Maia City (')).toBe(true);
	expect(rules).toContain('- Ask before merging.');
});

test('a session whose live server joins late is given the rules and the wake, once it joins', async () => {
	await run('brain.handoff', {
		project: 'maia.city',
		text: 'Seeded handoff: next, the rules gate.'
	});

	// The first request goes out before the connector has joined: nothing to hand over yet.
	await hooks['session.start']($, { cwd: '/Users/ada/dev/maia.city' }, async (e: object) => e);
	await settle();
	expect((await context()).blocks).toEqual([]);
	expect(invalidated).toEqual([]);

	// The connector joins; the next board read finds it, and the engine reads the context again.
	tools = [
		...tools,
		{ name: `mcp__${LIVE}__search`, mcp: true },
		{ name: `mcp__${LIVE}__execute`, mcp: true }
	];
	every[60_000]();
	await settle();
	expect(invalidated).toEqual(['prompt.context']);

	const { blocks } = await context();
	expect(blocks.map((b) => b.name)).toEqual(['maiaRules', 'maiaBrain']);
	expect(blocks[0].text).toBe(await build());
	expect(blocks[1].text).toContain('Seeded handoff: next, the rules gate.');

	// Owed once: later board reads do not ask again.
	every[60_000]();
	await settle();
	expect(invalidated).toEqual(['prompt.context']);
});
