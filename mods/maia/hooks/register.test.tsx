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

/** A stand-in board behind the maia MCP; records every op called. */
function board(on: (event: string, hook: (...a: any[]) => unknown) => void) {
	const ops: { op: string; input?: Record<string, unknown> }[] = [];
	const prompts: string[] = [];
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
			ops.push(...e.args.calls);
			return ok(
				...e.args.calls.map((c) => {
					if (c.op === 'intent.list')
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
								id: 'i-2',
								name: 'I-30',
								title: 'Chat button',
								description: '',
								state: 'idea',
								claim_agent: null
							}
						];
					if (c.op === 'intent.claim')
						return {
							claim: { token: 3, expires_at: '2026-12-07T13:00:00Z' },
							brief: { title: 'Claude mod', goal: 'Delegate both ways', todos: [], gates: [] }
						};
					if (c.op === 'intent.heartbeat') return { expires_at: '2026-12-07T13:10:00Z' };
					if (c.op === 'intent.inbox') return { messages: [] };
					return { id: 'w', txid: '1' };
				})
			);
		}
	);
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
	on('clock.every', () => ({ value: {} }));
	on('session.start', (_, e) => ({ cwd: e.cwd }));
	await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });
	await $.command.run({ command: 'maia', args: '' });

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
	on('clock.every', () => ({ value: {} }));
	on('session.start', (_, e) => ({ cwd: e.cwd }));
	on('tool.call', () => ({
		result: { stdout: 'https://github.com/MaiaCityCoop/maia.city/pull/97\n' }
	}));
	await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true });
	await $.command.run({ command: 'maia', args: '' });
	const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
	await ui.press({ key: 'take-I-31' });
	await ui.unmount();

	await $.tool.call({ tool: 'Bash', command: 'gh pr create --base main --title x --body y' });
	const upd = b.ops.find((o) => o.op === 'intent.update');
	expect(upd?.input).toEqual({ intent: 'i-1', pr_number: 97 });
	expect(b.ops.some((o) => o.op === 'trace.append')).toBe(true);
});
