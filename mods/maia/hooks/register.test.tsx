import { expect, test } from 'claude-code/testing';

const PANE = {
	plugin: 'maia',
	component: 'Pane',
	requestId: 'maia-board',
	props: {
		title: 'Maia City',
		isFocused: false,
		bodyColumns: 50,
		placement: 'dock',
		scroll: { offset: 0, bodyRows: 30 },
		view: {}
	}
} as const;

/** Lets the mod's background work (a void workerTick) finish. */
const settle = () =>
	new Promise<void>((res) =>
		(globalThis as unknown as { setTimeout: (f: () => void, ms: number) => void }).setTimeout(
			res,
			80
		)
	);

const ok = (...results: unknown[]) => ({
	value: {
		content: [
			{
				type: 'text',
				text: JSON.stringify({ results: results.map((result) => ({ op: 'x', ok: true, result })) })
			}
		],
		isError: false
	}
});

/** A stand-in board behind the maia MCP; records every op called. */
function board(
	on: (event: string, hook: (...a: any[]) => unknown) => void,
	inbox: { body: string; sender: string }[] = [],
	/** I-64: the delegated intent i-3 as the board sees it later, and its PR's facts. */
	later: { state?: string; pr_number?: number; pr?: Record<string, unknown> } = {}
) {
	const ops: { op: string; input?: Record<string, unknown> }[] = [];
	const prompts: string[] = [];
	// I-200: the session's live MCP, found by what its search answers; maia here, any name works.
	on('tool.list', () => ({
		value: [
			{ name: 'mcp__maia__search', description: 'search', mcp: true },
			{ name: 'mcp__maia__execute', description: 'execute', mcp: true }
		]
	}));
	on(
		'mcp.call',
		(
			_: unknown,
			e: {
				server: string;
				tool: string;
				args: { calls: { op: string; input?: Record<string, unknown> }[] };
			}
		) => {
			if (e.tool === 'search')
				return {
					value: {
						content: [{ type: 'text', text: JSON.stringify({ env: 'live', operations: [] }) }],
						isError: false
					}
				};
			ops.push(...e.args.calls);
			return ok(
				...e.args.calls.map((c) => {
					if (c.op === 'intent.queue') {
						// I-162: the mod reads the small queue; the held intent comes with it.
						const intents = board();
						const held = intents.find((i) => i.id === c.input?.intent);
						return {
							intents: intents.filter((i) => !i.pr_number),
							pending: [],
							...(c.input?.intent && {
								held: held
									? {
											id: held.id,
											name: held.name,
											state: held.state,
											pr_number: held.pr_number ?? null
										}
									: null
							})
						};
					}
					return other(c);
				})
			);
		}
	);
	function board() {
		return [
			{
				id: 'i-1',
				name: 'I-31',
				title: 'Claude mod',
				description: 'Two-way delegation',
				state: 'defined',
				claim_agent: null
			},
			{
				id: 'i-3',
				name: 'I-12',
				title: 'Dispatch',
				description: '',
				state: later.state ?? 'idea',
				claim_agent: null,
				delegate_to: 'claude',
				pr_number: later.pr_number ?? null
			},
			{
				id: 'i-2',
				name: 'I-30',
				title: 'Chat button',
				description: '',
				state: 'idea',
				claim_agent: null
			}
		];
	}
	function other(c: { op: string; input?: Record<string, unknown> }) {
		if (c.op === 'intent.claim')
			return {
				claim: { token: 3, expires_at: '2026-12-07T13:00:00Z' },
				brief: { title: 'Claude mod', goal: 'Delegate both ways', todos: [], gates: [] }
			};
		if (c.op === 'intent.heartbeat') return { expires_at: '2026-12-07T13:10:00Z' };
		if (c.op === 'intent.inbox') return { messages: inbox.splice(0) };
		if (c.op === 'intent.pr_status') return later.pr ? { 'i-3': later.pr } : {};
		return { id: 'w', txid: '1' };
	}
	on('prompt.submit', (_: unknown, e: { text: string }) => {
		prompts.push(e.text);
		return { text: e.text };
	});
	on('ui.status', () => ({ value: undefined }));
	on('ui.toast', () => ({ value: undefined }));
	return { ops, prompts };
}

test('the board lists defined, unclaimed intents; Take claims one and hands over its brief', async ($, on) => {
	const b = board(on);
	on('command.register', () => ({ value: { command: 'maia' } }));
	on('ui.open', () => ({ value: { isPlaced: true } }));
	on('clock.every', () => ({ value: undefined }));
	on('session.start', (_, e) => ({ cwd: e.cwd }));
	await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });
	await $.command.run({ command: 'maia', args: '' } as never);

	const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
	expect((await ui.find({ type: 'Text', text: /I-31/ }))?.text).toContain('Claude mod');
	expect(await ui.find({ type: 'Text', text: /I-30/ })).toBeUndefined();
	await ui.press({ key: 'take-I-31' });

	expect(b.ops.some((o) => o.op === 'intent.claim' && o.input?.intent === 'i-1')).toBe(true);
	expect(b.prompts[0]).toContain('You have claimed I-31');
	expect((await ui.find({ type: 'Text', text: /Working on/ }))?.text).toContain('I-31');
	await ui.unmount();
});

test('gh pr create records the PR on the claimed intent', async ($, on) => {
	const b = board(on);
	on('command.register', () => ({ value: { command: 'maia' } }));
	on('ui.open', () => ({ value: { isPlaced: true } }));
	on('clock.every', () => ({ value: undefined }));
	on('session.start', (_, e) => ({ cwd: e.cwd }));
	on('tool.call', () => ({
		result: { stdout: 'https://github.com/MaiaCityCoop/maia.city/pull/97\n' }
	}));
	await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });
	await $.command.run({ command: 'maia', args: '' } as never);
	const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
	await ui.press({ key: 'take-I-31' });
	await ui.unmount();

	await $.tool.call({
		tool: 'Bash',
		command: 'gh pr create --base main --title "Claude mod (I-31)" --body y'
	});
	const upd = b.ops.find((o) => o.op === 'intent.update');
	expect(upd?.input).toEqual({ intent: 'i-1', pr_number: 97 });
	expect(b.ops.some((o) => o.op === 'trace.append')).toBe(true);
});

test('a claim the agent makes through the MCP is kept by the mod', async ($, on) => {
	const b = board(on);
	const claimed = JSON.stringify({
		results: [
			{
				op: 'intent.claim',
				ok: true,
				result: {
					claim: { token: 5, expires_at: '2026-12-07T14:00:00Z' },
					brief: { id: 'i-3', name: 'I-12', title: 'Dispatch' }
				}
			}
		]
	});
	on('tool.call', (_: unknown, e: { tool: string }) =>
		e.tool === 'Bash'
			? { result: { stdout: 'https://github.com/MaiaCityCoop/maia.city/pull/121\n' } }
			: { result: { content: [{ type: 'text', text: claimed }] } }
	);
	await $.tool.call({
		tool: 'mcp__maia__execute',
		calls: [{ op: 'intent.claim', input: { intent: 'I-12' } }]
	} as never);
	await $.tool.call({ tool: 'Bash', command: 'gh pr create --title "Dispatch (I-12)" --body y' });
	expect(b.ops.find((o) => o.op === 'intent.update')?.input).toEqual({
		intent: 'i-3',
		pr_number: 121
	});
});

test('maia worker: the session claims the next delegated idea by itself and is told to define it first', async ($, on) => {
	const b = board(on);
	on('clock.every', () => ({ value: undefined }));
	on('command.register', () => ({ value: { command: 'maia' } }));
	on('session.start', (_, e) => ({ cwd: e.cwd }));
	await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });
	const r = await $.prompt.submit({ text: 'maia worker' } as never);
	expect(JSON.stringify(r)).toContain('worker');
	await settle();
	expect(b.ops.some((o) => o.op === 'intent.claim' && o.input?.intent === 'i-3')).toBe(true);
	const brief = b.prompts.find((p) => p.includes('You are a Maia City worker'));
	expect(brief).toContain('I-12');
});

test('a worker keeps its intent when the PR opens; a PR for other work is not recorded (I-64)', async ($, on) => {
	const b = board(on);
	on('clock.every', () => ({ value: undefined }));
	on('command.register', () => ({ value: { command: 'maia' } }));
	on('session.start', (_, e) => ({ cwd: e.cwd }));
	on('tool.call', () => ({
		result: { stdout: 'https://github.com/MaiaCityCoop/maia.city/pull/120\n' }
	}));
	await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });
	await $.prompt.submit({ text: 'maia worker' } as never);
	await settle();
	await $.tool.call({ tool: 'Bash', command: 'gh pr create --title "Other work (I-63)" --body y' });
	expect(b.ops.some((o) => o.op === 'intent.update')).toBe(false);
	await $.tool.call({ tool: 'Bash', command: 'gh pr create --head aven/i-12-dispatch --title x' });
	expect(b.ops.some((o) => o.op === 'intent.update' && o.input?.pr_number === 120)).toBe(true);
	expect(b.ops.some((o) => o.op === 'intent.release')).toBe(false);
});

test('a worker gets its conflicting PR back as work, and lets go once it is merged (I-64)', async ($, on) => {
	const later: { state?: string; pr_number?: number; pr?: Record<string, unknown> } = {};
	const b = board(on, [], later);
	on('clock.every', () => ({ value: undefined }));
	// Each 'maia worker' runs one worker tick, as the clock and turn.complete do.
	const tick = () => void $.prompt.submit({ text: 'maia worker' } as never);
	on('command.register', () => ({ value: { command: 'maia' } }));
	on('session.start', (_, e) => ({ cwd: e.cwd }));
	await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });
	await $.prompt.submit({ text: 'maia worker' } as never);
	await settle();
	Object.assign(later, {
		state: 'working',
		pr_number: 120,
		pr: { conflict: true, review: false, queued: false, checks: [] }
	});
	tick();
	await settle();
	expect(b.prompts.some((p) => /#120.*merge conflict/.test(p))).toBe(true);
	expect(b.ops.some((o) => o.op === 'intent.release')).toBe(false);
	Object.assign(later, { state: 'merged' });
	tick();
	await settle();
	expect(b.ops.some((o) => o.op === 'intent.release')).toBe(true);
});

test('a .maia-worker file in the session folder makes it a worker', async ($, on) => {
	const b = board(on);
	on('clock.every', () => ({ value: undefined }));
	on('command.register', () => ({ value: { command: 'maia' } }));
	on('fs.exists', (_: unknown, e: { path: string }) => ({ value: e.path === '/w/.maia-worker' }));
	on('session.start', (_, e) => ({ cwd: e.cwd }));
	await $.session.start({ cwd: '/w', surface: 'desktop', isInteractive: true });
	await settle();
	expect(b.ops.some((o) => o.op === 'intent.claim' && o.input?.intent === 'i-3')).toBe(true);
});

test('a board message reaches the agent on the next tool result, mid-turn (I-26)', async ($, on) => {
	const inbox: { body: string; sender: string }[] = [];
	const b = board(on, inbox);
	const claimed = JSON.stringify({
		results: [
			{
				op: 'intent.claim',
				ok: true,
				result: {
					claim: { token: 7, expires_at: '2026-12-07T14:00:00Z' },
					brief: { id: 'i-26', name: 'I-26', title: 'Inbox hook' }
				}
			}
		]
	});
	on('tool.call', (_: unknown, e: { tool: string }) =>
		e.tool === 'Read'
			? { result: { file: 'x' } }
			: { result: { content: [{ type: 'text', text: claimed }] } }
	);
	await $.tool.call({
		tool: 'mcp__maia__execute',
		calls: [{ op: 'intent.claim', input: { intent: 'I-26' } }]
	} as never);
	// The message is sent while the agent works.
	inbox.push({ body: 'Keep the PR small', sender: 'Samuel' });
	const ran = (await $.tool.call({ tool: 'Read', file_path: '/x' } as never)) as {
		context?: readonly string[];
	};
	expect(b.ops.some((o) => o.op === 'intent.inbox' && o.input?.token === 7)).toBe(true);
	expect(JSON.stringify(ran.context ?? [])).toContain('Samuel: Keep the PR small');
	const again = (await $.tool.call({ tool: 'Read', file_path: '/x' } as never)) as {
		context?: readonly string[];
	};
	expect(again.context ?? []).toEqual([]);
});
