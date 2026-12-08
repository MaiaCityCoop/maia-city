// I-121: a busy model is waited out, then replaced; failing that, one plain sentence.
import { afterAll, expect, test } from 'bun:test';
import { claimsAction } from '../api/maia-ground';

let stop = async () => {};
afterAll(() => stop());
const busy = () => Object.assign(new Error('model at capacity'), { status: 429 });
const sleep = async () => {};

test('retries, then the second model, then ai_busy; other errors pass at once', async () => {
	const { firstFree } = await import('../api/busy');
	const asked: string[] = [];
	const call = async (model: string) => {
		asked.push(model);
		if (model === 'a') throw busy();
		return model;
	};
	expect(await firstFree(['a', 'b'], call, { sleep })).toBe('b');
	expect(asked).toEqual(['a', 'a', 'a', 'b']);
	await expect(firstFree(['a'], call, { sleep })).rejects.toThrow('ai_busy');
	const broken = async () => Promise.reject(new Error('bad request'));
	await expect(firstFree(['a', 'b'], broken, { sleep })).rejects.toThrow('bad request');
});

test('a message that met a busy model is not kept in the history', async () => {
	const { startLocal } = await import('../api/local');
	const filesDir = `/tmp/maia-busy-${process.pid}`;
	stop = (await startLocal({ dataDir: 'memory://', apiUrl: 'http://localhost:0', filesDir })).stop;
	const { runOp, OpError } = await import('../api/ops');
	const { setAiGateway } = await import('../api/ai');
	setAiGateway({ chat: async () => Promise.reject(new OpError(400, 'ai_busy')) });
	const admin = { id: 'u-a', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false } as const;
	await expect(runOp('maia.chat', { message: 'hi' }, admin)).rejects.toThrow('ai_busy');
	expect(await runOp('maia.history', {}, admin)).toEqual({ messages: [] });
	setAiGateway(null);
});

test('the chat says it plainly and keeps the message; no route errors', async () => {
	const { chatError } = await import('../src/lib/maia-errors');
	expect(chatError('ai_busy')).toMatchObject({ keep: true });
	expect(chatError('ai_busy').text).toContain('busy');
	expect(chatError('internal').text).not.toMatch(/api|internal|POST/i);
	expect(chatError('stream_broken').keep).toBe(false);
});

test('a claimed move is a claim, whatever words the quoted title holds', () => {
	expect(claimsAction('Done. I-83 ("States from git") is moved from idea to waiting.')).toBe(true);
	expect(claimsAction('I-83 ("Ask if we can") is moved from idea to waiting.')).toBe(true);
	expect(claimsAction('I-83 (not yet built) has not been moved.')).toBe(false);
});
