// I-152: Claude Code refuses a mod with two hooks for one event and matcher, so none of it ran.
// An idle worker claims the next free delegated intent once and skips blocked ones, among them
// one that still waits for an intent it needs (I-260: needs come from intent.queue, not a phrase).
import { expect, mock, test } from 'bun:test';

type F = (...a: any[]) => any;
const ids = ['busy', 'waits', 'overlaps', 'open'];
const list = ids.map((id, n) => ({
	id,
	name: `I-${n + 1}`,
	state: n ? 'idea' : 'working',
	claim_agent: n ? null : 'x',
	delegate_to: 'claude',
	// I-260: what it still waits for, as intent.queue answers it from its intent.needs links.
	needs: id === 'waits' ? ['I-1'] : []
}));

test('one hook per event and matcher; one poll, one claim of free work', async () => {
	mock.module('claude-code', () => ({
		atom: (_: unknown, value: unknown) => ({ value }),
		read: async (_: unknown, a: { value: unknown }) => a.value,
		update: async (_: unknown, a: { value: unknown }, f: F) => void (a.value = f(a.value))
	}));
	mock.module('react/jsx-dev-runtime', () => ({ jsxDEV: () => null, Fragment: 'f' }));
	const hooks: Record<string, F> = {};
	const twice: string[] = [];
	(await import('../mods/maia/hooks/register?worker' as string)).register(
		(event: string, a: object | F, b?: F) => {
			const key = b ? `${event} ${JSON.stringify(a)}` : event;
			if (hooks[key]) twice.push(key);
			hooks[key] = b ?? (a as F);
			return { catch: () => {} };
		}
	);
	expect(twice).toEqual([]);

	const claimed: string[] = [];
	const prompts: string[] = [];
	let poll: F = () => {};
	const answer = (op: string, intent: string) => {
		if (op === 'intent.list') return list;
		// I-162: the mod reads the small queue; the same rows answer it.
		if (op === 'intent.queue') return { intents: list, pending: ['I-1'] };
		if (op === 'intent.overlaps')
			return { overlaps: intent === 'overlaps' ? [{ state: 'working' }] : [] };
		if (op === 'intent.claim') claimed.push(intent);
		return { claim: { token: 1 }, brief: {} };
	};
	const $: Record<string, unknown> = {
		// I-200: the session's live MCP, found by what its search answers.
		tool: { list: async () => [{ name: 'mcp__live__search' }, { name: 'mcp__live__execute' }] },
		mcp: {
			call: async (_: string, tool: string, a: { calls: { op: string; input?: any }[] }) => {
				if (tool === 'search')
					return {
						content: [{ type: 'text', text: JSON.stringify({ env: 'live', operations: [] }) }]
					};
				const results = a.calls.map((c) => ({
					ok: true,
					result: answer(c.op, c.input?.intent)
				}));
				return { content: [{ type: 'text', text: JSON.stringify({ results }) }] };
			}
		},
		fs: { exists: async (p: string) => p.endsWith('/.maia-worker') },
		clock: { every: (ms: number, f: F) => ms === 60_000 && (poll = f) },
		command: { register: async () => {} },
		ui: { status: () => {}, toast: () => {} },
		prompt: { submit: async (p: { text: string }) => void prompts.push(p.text) }
	};
	await hooks['session.start']($, { cwd: '/w' }, (e: unknown) => e);
	poll();
	poll();
	await new Promise((r) => setTimeout(r, 50));
	expect(claimed).toEqual(['open']);
	expect(prompts.join()).toContain('claimed I-4');
});
