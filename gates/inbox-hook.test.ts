// I-26: a message sent to a claimed intent reaches the holding session within one step. The
// maia mod reads intent.inbox after every tool call of the main loop and attaches the unread
// messages to that tool's result as context, without the agent asking for them.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import { deliverInbox, type InboxCall } from '../mods/maia/hooks/inbox';

const held = { intent: 'i-26', name: 'I-26', token: 4 };

function board(messages: { body: string; sender: string }[]) {
	const calls: InboxCall[] = [];
	const exec = async (c: InboxCall[]) => {
		calls.push(...c);
		return c.map(() => ({ messages: calls.length > 1 ? [] : messages }));
	};
	return { calls, exec };
}

test('a message waiting for the held intent rides on the next tool result as context', async () => {
	const b = board([{ body: 'Use the existing retry helper', sender: 'Samuel' }]);
	const ran = await deliverInbox(b.exec, held, { tool: 'Bash' }, { result: 'ok', context: ['x'] });
	expect(b.calls).toEqual([{ op: 'intent.inbox', input: { intent: 'i-26', token: 4 } }]);
	expect(ran.result).toBe('ok');
	expect(ran.context?.[0]).toBe('x');
	expect(ran.context?.[1]).toContain('I-26');
	expect(ran.context?.[1]).toContain('Samuel: Use the existing retry helper');
});

test('no message, no claim, a subagent or a denied call: the result is untouched', async () => {
	const b = board([]);
	const r = { result: 'ok' };
	expect(await deliverInbox(b.exec, held, { tool: 'Read' }, r)).toBe(r);
	const c = board([{ body: 'hi', sender: 'S' }]);
	expect(await deliverInbox(c.exec, null, { tool: 'Read' }, r)).toBe(r);
	expect(await deliverInbox(c.exec, held, { tool: 'Read', agentId: 'a1' }, r)).toBe(r);
	const denied = { deny: 'no' };
	expect(await deliverInbox(c.exec, held, { tool: 'Bash' }, denied)).toBe(denied);
	expect(c.calls).toEqual([]);
});

test("the agent's own inbox read is not read again; a failed read changes nothing", async () => {
	const b = board([{ body: 'hi', sender: 'S' }]);
	const r = { result: 'ok' };
	const own = { tool: 'mcp__maia__execute', calls: [{ op: 'intent.inbox' }] };
	expect(await deliverInbox(b.exec, held, own, r)).toBe(r);
	expect(b.calls).toEqual([]);
	const failing = async () => {
		throw new Error('not_holder');
	};
	expect(await deliverInbox(failing, held, { tool: 'Bash' }, r)).toBe(r);
});

test('the mod wires it: every tool call of the session runs deliverInbox', () => {
	const src = readFileSync(new URL('../mods/maia/hooks/register.tsx', import.meta.url), 'utf8');
	expect(src).toMatch(/from '\.\/inbox'/);
	expect(src).toMatch(/on\('tool\.call', async \(\$, e, next\) => \{[\s\S]{0,400}deliverInbox\(/);
});
