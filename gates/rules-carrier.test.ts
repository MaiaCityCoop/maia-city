// G (I-278) A local session gets live's rules from CLAUDE.md, with no mod and no hook. The desktop
// app drops a claude.ai connector's MCP instructions (I-214), and until now only the maia mod's
// maiaRules context block carried them there. Claude Code loads the repository's CLAUDE.md in every
// client and again after each compaction, so CLAUDE.md now has the session itself run rules.get
// through the live MCP whenever its context holds no '# Maia City (' rules. This gate proves the
// pieces fit: CLAUDE.md names the op and the heading, rules.get really answers text that opens with
// that heading, and the mod no longer carries a rules block of its own.
import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { User } from '../api/identity';

const agent: User = {
	id: 'u-carrier',
	name: 'Ada',
	role: 'admin',
	liveRole: 'admin',
	agent: true,
	session: 'mcp-carrier-1'
};
const claude = () => readFileSync('CLAUDE.md', 'utf8');
/** The heading CLAUDE.md tells the session to look for, as CLAUDE.md writes it. */
const marker = () => claude().match(/`(# Maia City \()`/)?.[1] ?? null;

let run: (name: string, input: object) => Promise<any>;
let stop = async () => {};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-carrier-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input) => ops.runOp(name, input, agent);
});
afterAll(() => stop());

test('CLAUDE.md has the session read the rules with rules.get when its context holds none', () => {
	const text = claude();
	expect(marker(), 'CLAUDE.md names the rules heading to look for').toBe('# Maia City (');
	expect(text).toMatch(/`rules\.get`/);
	expect(text).toMatch(/`execute`/);
	// It must say when: before any other work, and again after a compaction.
	expect(text).toMatch(/before (any|anything) else/i);
	expect(text).toMatch(/compact/i);
	// The old wording promised the MCP's instructions would arrive; in the desktop app they do not.
	expect(text).not.toMatch(/registered in this project/);
});

test('rules.get really answers text that opens with the heading CLAUDE.md names', async () => {
	const { text } = (await run('rules.get', {})) as { text: string };
	expect(text.startsWith(marker() ?? '<none>')).toBe(true);
	expect(text).toContain('`search` finds operations; `execute` runs them.');
});

test('the mod carries no rules of its own: no rules hook, no rules block, no rules.get', async () => {
	expect(existsSync('mods/maia/hooks/rules.ts'), 'mods/maia/hooks/rules.ts is still there').toBe(
		false
	);
	for (const f of readdirSync('mods/maia/hooks'))
		expect(readFileSync(`mods/maia/hooks/${f}`, 'utf8'), f).not.toMatch(
			/maiaRules|RULES_BLOCK|'rules\.get'/
		);

	// Run for real: with a live server present, the mod asks live for neither rules nor wake.
	mock.module('claude-code', () => ({
		atom: (_: unknown, value: unknown) => ({ value }),
		read: async (_: unknown, a: { value: unknown }) => a.value,
		update: async () => {}
	}));
	mock.module('react/jsx-dev-runtime', () => ({ jsxDEV: () => null, Fragment: 'f' }));
	type F = (...a: any[]) => any;
	const hooks: Record<string, F> = {};
	(await import('../mods/maia/hooks/register?carrier' as string)).register(
		(event: string, a: object | F, b?: F) => {
			hooks[b ? `${event} ${JSON.stringify(a)}` : event] = b ?? (a as F);
			return { catch: () => {} };
		}
	);
	const asked: string[] = [];
	const text = (body: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(body) }] });
	const $ = new Proxy(
		{
			tool: { list: async () => [{ name: 'mcp__live__search' }, { name: 'mcp__live__execute' }] },
			mcp: {
				call: async (_: string, tool: string, a: { calls?: { op: string; input?: object }[] }) => {
					if (tool === 'search') return text({ env: 'live', operations: [] });
					const results = [];
					for (const c of a.calls ?? []) {
						asked.push(c.op);
						results.push({ op: c.op, ok: true, result: await run(c.op, c.input ?? {}) });
					}
					return { ...text({ results }), isError: false };
				}
			},
			session: { cwd: async () => '/Users/ada/dev/maia.city' },
			clock: { every: () => {} },
			ui: { status: () => {}, toast: () => {}, invalidate: () => {} }
		} as Record<string, unknown>,
		{ get: (t, k: string) => t[k] ?? new Proxy({}, { get: () => async () => {} }) }
	);
	await hooks['session.start']($, { cwd: '/Users/ada/dev/maia.city' }, async (e: object) => e);
	// I-279: the mod adds no context at all; the wake comes with the rules from live itself.
	expect(hooks['prompt.context']).toBeUndefined();
	await hooks['prompt.submit']?.($, { text: 'carry on with the gate' }, async (e: object) => e);
	expect(asked).not.toContain('rules.get');
	expect(asked).not.toContain('brain.wake');
});
