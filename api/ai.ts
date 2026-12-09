// avenMAIA's model (I-29), behind one seam. On live it is RedPill's attested gateway: the
// connection verifies the TEE attestation and pins its TLS key, and every answer's signed
// receipt is verified before anything acts on it. Tests install a scripted gateway instead.
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { firstFree } from './busy';
import { config } from './config';
import { credential } from './services';

export type ToolCall = {
	id: string;
	type: 'function';
	function: { name: string; arguments: string };
};
export type AiMessage = {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content: string | null;
	tool_calls?: ToolCall[];
	tool_call_id?: string;
};
export type ToolDef = {
	type: 'function';
	function: { name: string; description: string; parameters: Record<string, unknown> };
};
export type AiAnswer = { message: AiMessage; verified: boolean; receiptId?: string };
/**
 * onDelta, when given, receives the answer's text as the model writes it (I-33). It is not
 * verified yet: the answer, and with it every tool call, counts only once `verified` is true.
 */
export type AiGateway = {
	chat(o: {
		messages: AiMessage[];
		tools: ToolDef[];
		onDelta?: (text: string) => void;
		/** 'required': the answer must call a tool (I-85, after a claim with no call). */
		toolChoice?: 'required';
	}): Promise<AiAnswer>;
};

let installed: AiGateway | null = null;

/** Tests (and only tests) swap the gateway. */
export function setAiGateway(g: AiGateway | null) {
	installed = g;
}

/** The gateway, or null when this environment has no key. */
export function getAiGateway(): AiGateway | null {
	if (installed) return installed;
	if (!credential('redpill')) return null;
	installed = redpill();
	return installed;
}

type Attested = {
	aci: import('@phala/aci-verifier/runtime').AciConnection;
	client: import('openai').OpenAI;
};

/**
 * One attested, TLS-pinned connection to RedPill, opened on first use and refreshed when its
 * identity expires. Every POST through it must carry a receipt citing verified serving. Each
 * user (chat, the brain's embeddings) opens its own, so a receipt checked is its own exchange's.
 */
export function attested(apiKey: string): () => Promise<Attested> {
	let conn: Promise<Attested> | null = null;
	const connect = async (): Promise<Attested> => {
		const [{ connectAci }, { default: OpenAI }] = await Promise.all([
			import('@phala/aci-verifier/runtime'),
			import('openai')
		]);
		const aci = await connectAci({
			baseURL: config.ai.baseUrl,
			serving: { requireVerified: true, requireReceipt: true }
		});
		if (!aci.identity.transcript.verdict.verified) {
			await aci.close();
			throw new Error(`attestation not verified: ${aci.identity.transcript.verdict.line}`);
		}
		return { aci, client: new OpenAI({ baseURL: aci.baseURL, apiKey, fetch: aci.fetch }) };
	};
	return async () => {
		if (!conn) conn = connect().catch((e) => ((conn = null), Promise.reject(e)));
		const c = await conn;
		if (Date.now() >= c.aci.identity.expiresAt) await c.aci.refresh();
		return c;
	};
}

/** Our message as the OpenAI-compatible API takes it: each role with exactly its own fields. */
function toOpenAi(m: AiMessage): ChatCompletionMessageParam {
	switch (m.role) {
		case 'assistant':
			return { role: 'assistant', content: m.content, tool_calls: m.tool_calls };
		case 'tool':
			return { role: 'tool', content: m.content ?? '', tool_call_id: m.tool_call_id ?? '' };
		default:
			return { role: m.role, content: m.content ?? '' };
	}
}

/** RedPill through @phala/aci-verifier: attested, TLS-pinned, receipts verified per answer. */
function redpill(): AiGateway {
	const connection = attested(credential('redpill'));
	return {
		async chat({ messages, tools, onDelta, toolChoice }) {
			const { aci, client } = await connection();
			// Streamed (I-33): the verifier hashes the raw SSE bytes as they pass, so the receipt
			// checked after the last chunk covers exactly what was streamed.
			// I-121: a busy model is waited out, then the second private model answers. Only the
			// request is retried, before any text; the SDK's own retries are off.
			const stream = await firstFree([config.ai.model, config.ai.fallbackModel], (model) =>
				client.chat.completions.create(
					{
						model,
						messages: messages.map(toOpenAi),
						// I-169: a call without tools (the ingest write step) sends none, not an empty list.
						...(tools.length ? { tools } : {}),
						...(toolChoice ? { tool_choice: toolChoice } : {}),
						stream: true
					},
					{ maxRetries: 0 }
				)
			);
			const message = await collect(stream, onDelta);
			const audit = await aci.verifyReceipt();
			return {
				message,
				verified: audit.transcript.verdict.verified,
				receiptId: audit.receiptId
			};
		}
	};
}

/**
 * The brain's embeddings (I-98) through their own attested connection: each batch is used only
 * when its receipt verifies, so memory text goes only to verified TEE serving. Batches run one
 * at a time, so the receipt checked is the batch's own.
 */
export function attestedEmbeddings(apiKey: string, model: string, dims: number) {
	const connection = attested(apiKey);
	let queue: Promise<unknown> = Promise.resolve();
	const one = async (input: string[]) => {
		const { aci, client } = await connection();
		const res = await client.embeddings.create({ model, input, dimensions: dims });
		const audit = await aci.verifyReceipt();
		if (!audit.transcript.verdict.verified)
			throw new Error(`embedding receipt not verified: ${audit.transcript.verdict.line}`);
		return res.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
	};
	return (input: string[]): Promise<number[][]> => {
		const next = queue.then(() => one(input));
		// The queue only orders calls; each caller still gets its own failure from next.
		queue = next.catch(() => {});
		return next;
	};
}

type Chunk = {
	choices: {
		delta?: {
			content?: string | null;
			tool_calls?: {
				index: number;
				id?: string;
				function?: { name?: string; arguments?: string };
			}[];
		};
	}[];
};

/** Joins a streamed completion into one message; text deltas are passed on as they come. */
export async function collect(
	stream: AsyncIterable<Chunk>,
	onDelta?: (text: string) => void
): Promise<AiMessage> {
	let content = '';
	const calls: ToolCall[] = [];
	for await (const chunk of stream) {
		const delta = chunk.choices[0]?.delta;
		if (delta?.content) {
			content += delta.content;
			onDelta?.(delta.content);
		}
		for (const t of delta?.tool_calls ?? []) {
			const c = (calls[t.index] ??= {
				id: '',
				type: 'function',
				function: { name: '', arguments: '' }
			});
			c.id ||= t.id ?? '';
			c.function.name += t.function?.name ?? '';
			c.function.arguments += t.function?.arguments ?? '';
		}
	}
	return {
		role: 'assistant',
		content: content || null,
		tool_calls: calls.filter(Boolean)
	};
}
