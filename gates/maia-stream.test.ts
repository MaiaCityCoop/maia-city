// I-38: avenMAIA's answers stream in realtime. POST /api/maia/stream answers with server-sent
// events; her text reaches the reader while the model is still writing, tool calls still wait
// for a verified receipt, and the chat in the browser reads the stream.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { AiChat, AiGateway } from '../api/ai';
import type { User } from '../api/identity';

let stop = async () => {};
let setAiGateway: (g: AiGateway | null) => void;
let maiaStream: (user: User, raw: unknown) => Response;

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-stream-${process.pid}`
	});
	stop = local.stop;
	({ setAiGateway } = await import('../api/ai'));
	({ maiaStream } = await import('../api/routes/maia'));
});
afterAll(async () => {
	setAiGateway?.(null);
	await stop();
});

const admin: User = { id: 'u-1', name: 'Samuel', role: 'admin', liveRole: 'admin', agent: false };
const ask = { messages: [{ role: 'user', content: 'What is on the board?' }] };

type Frame = {
	type: string;
	text?: string;
	code?: string;
	step?: { tool: string };
	reply?: { reply: string };
};

/** Reads SSE frames as they arrive, calling seen() after each. */
async function frames(res: Response, seen: (f: Frame, all: Frame[]) => void = () => {}) {
	const reader = res.body!.getReader();
	const all: Frame[] = [];
	let buf = '';
	for (;;) {
		const { value, done } = await reader.read();
		if (done) return all;
		buf += new TextDecoder().decode(value);
		for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
			const line = buf.slice(0, i);
			if (!line.startsWith('data: ')) continue;
			const f = JSON.parse(line.slice(6)) as Frame;
			all.push(f);
			seen(f, all);
		}
	}
}

test('her text reaches the reader while the model is still writing; the verified reply ends the stream', async () => {
	let release = () => {};
	const held = new Promise<void>((r) => (release = r));
	let finished = false;
	let round = 0;
	setAiGateway({
		async chat({ onText }: AiChat) {
			round++;
			if (round === 1) {
				onText?.('Let me look. ');
				return {
					verified: true,
					receiptId: 'r-1',
					message: {
						role: 'assistant',
						content: 'Let me look. ',
						tool_calls: [
							{ id: 'c-1', type: 'function', function: { name: 'search', arguments: '{}' } }
						]
					}
				};
			}
			onText?.('Hel');
			await held; // the model keeps writing only after the reader has seen 'Hel'
			onText?.('lo');
			finished = true;
			return { verified: true, receiptId: 'r-2', message: { role: 'assistant', content: 'Hello' } };
		}
	});
	const res = maiaStream(admin, ask);
	expect(res.headers.get('content-type')).toContain('text/event-stream');
	let sawBeforeEnd = false;
	const all = await frames(res, (f) => {
		if (f.type === 'text' && f.text === 'Hel') {
			sawBeforeEnd = !finished;
			release();
		}
	});
	expect(sawBeforeEnd).toBe(true);
	expect(all.map((f) => f.type)).toEqual(['text', 'reset', 'step', 'text', 'text', 'done']);
	expect(all[2].step?.tool).toBe('search');
	expect(all.at(-1)?.reply?.reply).toBe('Hello');
});

test('an unverified answer ends the stream with an error and runs no tool', async () => {
	setAiGateway({
		async chat({ onText }: AiChat) {
			onText?.('x');
			return {
				verified: false,
				message: {
					role: 'assistant',
					content: null,
					tool_calls: [
						{ id: 'c-1', type: 'function', function: { name: 'search', arguments: '{}' } }
					]
				}
			};
		}
	});
	const all = await frames(maiaStream(admin, ask));
	expect(all.some((f) => f.type === 'step')).toBe(false);
	expect(all.at(-1)).toEqual({ type: 'error', code: 'unverified_answer' });
});

test('only admins, and only a valid conversation', async () => {
	expect(maiaStream({ ...admin, role: 'traveler' }, ask).status).toBe(403);
	expect(maiaStream(admin, { messages: [] }).status).toBe(400);
});

test('the API serves it and the chat reads it as a stream', async () => {
	const app = (await import('../api/index')).default;
	expect(app.routes.some((r) => r.method === 'POST' && r.path === '/api/maia/stream')).toBe(true);
	const chat = readFileSync(new URL('../src/lib/MaiaChat.svelte', import.meta.url), 'utf8');
	expect(chat).toContain('/api/maia/stream');
	expect(chat).toMatch(/getReader\(\)/);
});
