// G (I-162) A worker's board read stays small whatever the board's size. Seen 2026-12-08: with
// 149 intents intent.list answered 125,650 characters through the MCP, over the engine's limit on
// a tool result, so the maia mod's $.mcp.call got a "result exceeds maximum allowed tokens" note
// (isError false) instead of JSON; refresh failed silently and no idle worker claimed I-160 or
// I-161. The mod now reads intent.queue: the free intents, at most 20 of each kind, without
// descriptions; and a read that answers no JSON is said on the status line. I-260: each intent's
// needs are what it still waits for, from its intent.needs links.
import { expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('worker-queue');
/** A fifth of what still passed (intent.get, 47,375 characters): far under the engine's limit. */
const LIMIT = 20_000;

/** What the maia MCP's execute tool answers for these calls, as api/mcp.ts writes it. */
async function answered(calls: { op: string; input?: Record<string, unknown> }[]) {
	const { executeOps } = await import('../api/agent-tools');
	const { ada } = await import('../test/helpers/brain');
	return JSON.stringify(await executeOps(ada as never, calls), null, 2);
}

test('with 500 intents the queue answer stays under the limit and keeps the free work', async () => {
	const long = (n: number) => `Intent ${n}: ${'a long title of words '.repeat(4)}`.trim();
	const first = (await run('intent.create', { title: 'Comes first', state: 'idea' })).id;
	const [{ name }] = await sql(`SELECT 'I-' || seq AS name FROM intent WHERE id = $1`, [first]);
	const ids: string[] = [];
	for (let n = 1; n < 500; n++)
		ids.push(
			(
				await run('intent.create', {
					title: long(n),
					description: 'What this intent changes and why. '.repeat(8).trim(),
					state: n % 3 ? 'idea' : 'defined'
				})
			).id
		);
	await sql(`UPDATE intent SET delegate_to = 'claude' WHERE id = ANY($1::uuid[]) AND seq % 2 = 0`, [
		ids
	]);
	// I-260: each needs the first one through a link (intent.needs), not a phrase in its description.
	await sql(`INSERT INTO intent_need (intent_id, need_id) SELECT unnest($1::uuid[]), $2`, [
		ids,
		first
	]);
	const list = await answered([{ op: 'intent.list' }]);
	expect(list.length).toBeGreaterThan(LIMIT * 10);

	const text = await answered([{ op: 'intent.queue' }]);
	expect(text.length).toBeLessThanOrEqual(LIMIT);
	const q = JSON.parse(text).results[0].result;
	expect(q.intents.filter((i: { delegate_to: string }) => i.delegate_to === 'claude')).toHaveLength(
		20
	);
	expect(q.intents.filter((i: { delegate_to: string }) => i.delegate_to !== 'claude')).toHaveLength(
		20
	);
	const ours = q.intents.filter((i: { title: string }) => i.title.startsWith('Intent '));
	expect(ours.length).toBeGreaterThan(0);
	for (const i of ours) {
		expect(i).not.toHaveProperty('description');
		expect(i.needs).toEqual([name]);
	}
	expect(q.pending).toEqual([name]);
});

test('the queue leaves out claimed, PR and waiting intents, and answers the held one', async () => {
	const make = async (title: string) =>
		(await run('intent.create', { title, state: 'idea' })).id as string;
	const [claimed, withPr, asked, free] = await Promise.all(
		['claimed', 'with a PR', 'asked', 'free'].map((t) => make(`Queue ${t}`))
	);
	await sql(`DELETE FROM intent WHERE title LIKE 'Intent %'`);
	await sql(`UPDATE intent SET delegate_to = 'claude' WHERE id = ANY($1::uuid[])`, [
		[claimed, withPr, asked, free]
	]);
	await run('intent.claim', { intent: claimed });
	await run('intent.update', { intent: withPr, pr_number: 77 });
	await run('intent.ask', { intent: asked, question: 'Which one?' });
	const q = await run('intent.queue', { intent: withPr });
	const listed = q.intents.map((i: { id: string }) => i.id);
	expect(listed).toContain(free);
	for (const id of [claimed, withPr, asked]) expect(listed).not.toContain(id);
	expect(q.held).toMatchObject({ id: withPr, state: 'idea', pr_number: 77 });
});

type F = (...a: any[]) => any;

test('the mod reads intent.queue and says on the status line when a read answers no JSON', async () => {
	const src = readFileSync(new URL('../mods/maia/hooks/register.tsx', import.meta.url), 'utf8');
	expect(src).not.toMatch(/op: 'intent\.list'/);
	expect(src).toMatch(/op: 'intent\.queue'/);

	mock.module('claude-code', () => ({
		atom: (_: unknown, value: unknown) => ({ value }),
		read: async (_: unknown, a: { value: unknown }) => a.value,
		update: async (_: unknown, a: { value: unknown }, f: F) => void (a.value = f(a.value))
	}));
	mock.module('react/jsx-dev-runtime', () => ({ jsxDEV: () => null, Fragment: 'f' }));
	const hooks: Record<string, F> = {};
	(await import('../mods/maia/hooks/register?queue' as string)).register(
		(event: string, a: object | F, b?: F) => {
			hooks[b ? `${event} ${JSON.stringify(a)}` : event] = b ?? (a as F);
			return { catch: () => {} };
		}
	);
	const status: (string | undefined)[] = [];
	let tooLarge = true;
	let poll: F = () => {};
	const $ = {
		// I-200: the session's live MCP, found by what its search answers.
		tool: { list: async () => [{ name: 'mcp__live__search' }, { name: 'mcp__live__execute' }] },
		mcp: {
			call: async (_: string, tool: string) => ({
				content: [
					tool === 'search'
						? { type: 'text', text: JSON.stringify({ env: 'live', operations: [] }) }
						: {
								type: 'text',
								text: tooLarge
									? 'Error: result (125,650 characters across 3,139 lines) exceeds maximum allowed tokens.'
									: JSON.stringify({
											results: [{ ok: true, result: { intents: [], pending: [] } }]
										})
							}
				],
				isError: false
			})
		},
		fs: { exists: async () => false },
		clock: { every: (ms: number, f: F) => ms === 60_000 && (poll = f) },
		command: { register: async () => {} },
		ui: { status: (s?: string) => void status.push(s), toast: () => {} },
		prompt: { submit: async () => {} }
	};
	await hooks['session.start']($, { cwd: '/w' }, (e: unknown) => e);
	await new Promise((r) => setTimeout(r, 30));
	expect(status.at(-1)).toMatch(/^maia: board unreadable: intent\.queue answered no JSON/);
	tooLarge = false;
	poll();
	await new Promise((r) => setTimeout(r, 30));
	expect(status.at(-1)).toBeUndefined();
});
