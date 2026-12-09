// G (I-109) A fresh session really gets briefed. 2026-12-08 audit (compare-interface.md): no session
// was briefed: the installed mod was 0.7.0 without the brain, agent beliefs and journal lines and
// captures without a project were dropped, the wake asked for the transcript's id while handoffs
// are kept under the MCP session's, and the footer named an operation that cannot read by id.
// This runs the real mod (mods/maia/hooks/register.tsx) in a fresh module, its hooks driven the
// way Claude Code drives them, against the real ops on a local server, through one MCP session:
// what an agent keeps there is what the next briefing shows, and a prompt from another
// repository is never sent for a cue.
import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import type { User } from '../api/identity';

mock.module('claude-code', () => ({
	atom: (_key: unknown, value: unknown) => ({ value }),
	read: async (_$: unknown, a: { value: unknown }) => a.value,
	update: async () => {}
}));
mock.module('react/jsx-dev-runtime', () => ({ jsxDEV: () => null, Fragment: 'fragment' }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Hook = (...a: any[]) => Promise<any>;
const hooks: { event: string; matcher: object | null; fn: Hook }[] = [];
const sent: string[] = [];
let stop = async () => {};
let cwd = '/Users/ada/dev/maia.city/.claude/worktrees/fresh-one';
const agent: User = {
	id: 'u-brief',
	name: 'Ada',
	role: 'admin',
	liveRole: 'admin',
	agent: true,
	session: 'mcp-session-1'
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input: object, user?: User) => Promise<any>;

/** What Claude Code hands the mod: the session's live MCP (I-200), the session, inert UI and clock. */
const $ = new Proxy(
	{
		tool: { list: async () => [{ name: 'mcp__live__search' }, { name: 'mcp__live__execute' }] },
		mcp: {
			call: async (
				_server: string,
				tool: string,
				args: { calls: { op: string; input?: object }[] }
			) => {
				if (tool === 'search')
					return {
						content: [{ type: 'text', text: JSON.stringify({ env: 'live', operations: [] }) }]
					};
				const results = [];
				for (const c of args.calls) {
					sent.push(c.op);
					try {
						results.push({ op: c.op, ok: true, result: await run(c.op, c.input ?? {}) });
					} catch (e) {
						results.push({ op: c.op, ok: false, error: (e as Error).message });
						break;
					}
				}
				return { content: [{ type: 'text', text: JSON.stringify({ results }) }], isError: false };
			}
		},
		session: {
			cwd: async () => cwd,
			info: async () => ({ transcriptPath: '/t/transcript-9.jsonl' })
		}
	} as Record<string, unknown>,
	{ get: (t, k: string) => t[k] ?? new Proxy({}, { get: () => async () => {} }) }
);

/** Runs every unmatched hook of an event the way the engine chains them, outermost first. */
function raise(event: string, e: object, bottom: (e: object) => Promise<unknown>) {
	const chain = hooks.filter((h) => h.event === event && !h.matcher);
	const step = (i: number) => (ev: object) =>
		i < chain.length ? chain[i].fn($, ev, step(i + 1)) : bottom(ev);
	return step(0)(e);
}

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-briefs-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input, user = agent) => ops.runOp(name, input, user);
	// By a path in a variable: the mod's TSX is the engine's to check, not this workspace's tsc.
	const mod = '../mods/maia/hooks/register';
	const { register } = (await import(mod)) as { register: (on: never) => void };
	register(((event: string, a: object | Hook, b?: Hook) => {
		hooks.push({ event, matcher: b ? (a as object) : null, fn: (b ?? a) as Hook });
		return { catch: () => ({}) };
	}) as never);
});
afterAll(() => stop());

test('what an agent kept in this MCP session is in the next briefing, own handoff first', async () => {
	// The agent keeps things the way the instructions say, project left out where it holds anywhere.
	await run('brain.capture', {
		text: 'The judge reuses verdicts per gate since I-95.',
		impact: 'Seeded impact: reuse per gate cut the next stage to 60 s.'
	});
	await run('brain.believe', { content: 'Seeded belief: small PRs land faster.', verdict: 'hold' });
	await run('brain.journal', { text: 'Seeded journal: the brain woke today.' });
	await run('brain.handoff', { project: 'maia.city', text: 'Own handoff: next, the e2e gate.' });
	await run(
		'brain.handoff',
		{ project: 'maia.city', text: 'Other handoff: written later elsewhere.' },
		{ ...agent, session: 'mcp-session-2' }
	);
	await run('brain.capture', {
		text: 'Seeded for another repository.',
		impact: 'Elsewhere only.',
		project: 'client-x'
	});

	await raise('session.start', { cwd, surface: null, isInteractive: true }, async (e) => e);
	const out = (await raise('prompt.context', { blocks: [] }, async (e) => e)) as {
		blocks: { name: string; text: string }[];
	};
	const wake = out.blocks.find((b) => b.name === 'maiaBrain')?.text ?? '';
	expect(wake).toContain('<maia-brain');
	expect(wake).toContain('Seeded impact: reuse per gate');
	expect(wake).toContain('still forming, ');
	expect(wake).toContain('Seeded belief: small PRs land faster.');
	expect(wake).toContain('Seeded journal: the brain woke today.');
	const where = wake.slice(wake.indexOf('### where things were left'));
	expect(where.split('\n')[1]).toBe('> Own handoff: next, the e2e gate.');
	expect(where).toContain('Other handoff: written later elsewhere.');
	expect(wake).not.toContain('Elsewhere only.');
	// The footer names an operation that reads what it lists.
	expect(wake).not.toContain('brain.recall');
	const ids =
		/memory ids: ([^.]+)\. Read one whole with brain\.get/.exec(wake)?.[1].split(', ') ?? [];
	expect(ids.length).toBeGreaterThan(0);
	for (const id of ids) expect(await run('brain.get', { id })).toBeTruthy();
});

test('a prompt in this repository may carry a cue; from another repository nothing is sent', async () => {
	// Not in the briefing (no impact), so the cue may bring it up once.
	await run('brain.capture', { text: 'Gate plans are pinned per run since I-76.' });
	const prompt = 'Why are gate plans pinned per run in the judge?';
	const bottom = async (e: object) => e;
	const here = (await raise(
		'prompt.submit',
		{ text: prompt, origin: { kind: 'composer' }, wait: false },
		bottom
	)) as {
		context?: string[];
	};
	expect((here.context ?? []).join('\n')).toContain('Gate plans are pinned per run since I-76.');
	cwd = '/Users/ada/dev/client-x';
	await raise('session.start', { cwd, surface: null, isInteractive: true }, async (e) => e);
	const before = sent.filter((op) => op === 'brain.cue').length;
	const there = (await raise(
		'prompt.submit',
		{
			text: 'How does the judge reuse verdicts in this other repository?',
			origin: { kind: 'composer' },
			wait: false
		},
		bottom
	)) as { context?: string[] };
	expect(sent.filter((op) => op === 'brain.cue').length).toBe(before);
	expect(there.context ?? []).toEqual([]);
});

test('the version that carries this ships: the mod is above 0.7.0', async () => {
	const { version } = await Bun.file('mods/maia/.claude-plugin/plugin.json').json();
	expect(version).not.toBe('0.7.0');
});

test('what agents search says what the operations do; optional inputs are optional', async () => {
	const { catalog } = await import('../api/ops');
	const op = (name: string) => catalog(name).find((o) => o.name === name)!;
	const required = (name: string) => (op(name).input as { required?: string[] }).required ?? [];
	expect(required('brain.capture')).toEqual(['text']);
	expect(required('brain.wake')).toEqual(['project']);
	expect(required('brain.reflect')).not.toContain('verdict');
	// recall finds memories by words and meaning, with handoffs and journal entries beside them
	// (I-112), and an id is read with brain.get.
	const recall = op('brain.recall').description;
	expect(recall).toContain('Finds memories by words and meaning');
	expect(recall).toContain('handoffs and journal entries');
	expect(recall).toContain('brain.get { id }');
	expect(op('brain.handoff').description).toContain('Leave session out');
	await expect(
		run('brain.capture', { text: 'Importance auto is accepted.', importance: 'auto' })
	).resolves.toBeTruthy();
});

test('an old handoff still briefs a new session; a person rule is never pushed out by agent ones', async () => {
	const { getAdapters } = await import('../api/adapters');
	const person: User = { ...agent, agent: false, session: null };
	// Left four days ago in another session, in a quiet repository.
	await run(
		'brain.handoff',
		{ project: 'quiet.repo', text: 'Weekend handoff: pick up the migration.' },
		{ ...agent, session: 'mcp-friday' }
	);
	await getAdapters().db.query(
		`UPDATE brain_handoff SET created_at = now() - interval '4 days' WHERE project = 'quiet.repo'`
	);
	await run(
		'brain.capture',
		{ text: 'Ask before spending money.', standing: true, project: 'quiet.repo' },
		person
	);
	for (let i = 0; i < 6; i++)
		await run('brain.capture', { text: `Agent rule ${i}.`, standing: true, project: 'quiet.repo' });

	cwd = '/Users/ada/dev/quiet.repo';
	await raise('session.start', { cwd, surface: null, isInteractive: true }, async (e) => e);
	const out = (await raise('prompt.context', { blocks: [] }, async (e) => e)) as {
		blocks: { name: string; text: string }[];
	};
	const wake = out.blocks.find((b) => b.name === 'maiaBrain')?.text ?? '';
	expect(wake).toContain('> Weekend handoff: pick up the migration.');
	const rules = wake.slice(wake.indexOf('### how we work, every session'));
	expect(rules).toContain('Ask before spending money.');
	expect(rules).not.toContain('Agent rule');
});
