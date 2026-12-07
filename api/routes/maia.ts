// avenMAIA's chat as a stream (I-38): POST /api/maia/stream answers with server-sent events, so
// her text reaches the browser as the model writes it. Frames, one JSON object each:
//   { type: 'text', text }   a piece of her answer
//   { type: 'reset' }        the text so far preceded tool calls; drop it
//   { type: 'call', call }   a tool call she starts (tool, input), before it runs
//   { type: 'step', step }   that tool call's outcome (tool, input, ok)
//   { type: 'done', reply }  her verified answer (reply, steps, receipts)
//   { type: 'error', code }  nothing more comes
// Tools still run only after their answer's receipt is verified; streamed text is shown as it
// comes and the final reply replaces it once verified.
import { Hono } from 'hono';
import * as z from 'zod';
import type { AppEnv, User } from '../identity';
import { contextFor, OpError } from '../ops';
import { chatWithMaia, maiaChatInput } from '../ops/maia';

const encoder = new TextEncoder();
const PING_MS = 15_000;

/** The SSE response for one chat turn; errors arrive as an error frame, never a broken stream. */
export function maiaStream(user: User, rawInput: unknown): Response {
	if (user.role !== 'admin') return Response.json({ error: 'forbidden' }, { status: 403 });
	const parsed = maiaChatInput.safeParse(rawInput ?? {});
	if (!parsed.success)
		return Response.json({ error: `bad_input: ${z.prettifyError(parsed.error)}` }, { status: 400 });
	let ping: ReturnType<typeof setInterval> | undefined;
	let open = true;
	const body = new ReadableStream<Uint8Array>({
		async start(controller) {
			const send = (frame: object) => {
				if (open) controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
			};
			ping = setInterval(() => open && controller.enqueue(encoder.encode(': ping\n\n')), PING_MS);
			try {
				const reply = await chatWithMaia(contextFor(user), parsed.data.messages, {
					text: (text) => send({ type: 'text', text }),
					reset: () => send({ type: 'reset' }),
					call: (call) => send({ type: 'call', call }),
					step: (step) => send({ type: 'step', step })
				});
				send({ type: 'done', reply });
			} catch (e) {
				if (!(e instanceof OpError)) console.error(e);
				send({ type: 'error', code: e instanceof OpError ? e.code : 'internal' });
			} finally {
				clearInterval(ping);
				if (open) controller.close();
				open = false;
			}
		},
		cancel() {
			open = false;
			clearInterval(ping);
		}
	});
	return new Response(body, {
		headers: {
			'content-type': 'text/event-stream',
			'cache-control': 'no-cache, no-transform',
			'x-accel-buffering': 'no'
		}
	});
}

export const maiaRoutes = new Hono<AppEnv>().post('/stream', async (c) =>
	maiaStream(c.get('user'), await c.req.json().catch(() => ({})))
);
