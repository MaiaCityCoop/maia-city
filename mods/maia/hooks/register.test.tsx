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

/** A stand-in live server behind the maia MCP; records every op called. */
function live(
	on: (event: string, hook: (...a: any[]) => unknown) => void,
	inbox: { body: string; sender: string }[] = []
) {
	const ops: { op: string; input?: Record<string, unknown> }[] = [];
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
			return ok(...e.args.calls.map(other));
		}
	);
	function other(c: { op: string; input?: Record<string, unknown> }) {
		if (c.op === 'intent.heartbeat') return { expires_at: '2026-12-07T13:10:00Z' };
		if (c.op === 'intent.inbox') return { messages: inbox.splice(0) };
		return { id: 'w', txid: '1' };
	}
	on('ui.status', () => ({ value: undefined }));
	on('ui.toast', () => ({ value: undefined }));
	return { ops };
}

test('/maia opens the pane: the claim the agent made and the session-files switch, no board (I-217)', async ($, on) => {
	live(on);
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
	on('tool.call', () => ({ result: { content: [{ type: 'text', text: claimed }] } }));
	on('command.register', () => ({ value: { command: 'maia' } }));
	on('ui.open', () => ({ value: { isPlaced: true } }));
	on('clock.every', () => ({ value: undefined }));
	on('session.start', (_, e) => ({ cwd: e.cwd }));
	await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });
	await $.tool.call({
		tool: 'mcp__maia__execute',
		calls: [{ op: 'intent.claim', input: { intent: 'I-12' } }]
	} as never);
	await $.command.run({ command: 'maia', args: '' } as never);

	const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
	expect((await ui.find({ type: 'Text', text: /Working on/ }))?.text).toContain('I-12');
	expect(await ui.find({ type: 'Text', text: /I-31/ })).toBeUndefined();
	expect((await ui.find({ type: 'Button', text: /Session files/ }))?.text).toContain('on');
	await ui.unmount();
});

test('a board message reaches the agent on the next tool result, mid-turn (I-26)', async ($, on) => {
	const inbox: { body: string; sender: string }[] = [];
	const b = live(on, inbox);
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
