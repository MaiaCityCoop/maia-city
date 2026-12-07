// avenMAIA's model (I-29), behind one seam. On live it is RedPill's attested gateway: the
// connection verifies the TEE attestation and pins its TLS key, and every answer's signed
// receipt is verified before anything acts on it. Tests install a scripted gateway instead.
import { config } from './config';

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
	if (!config.ai.apiKey) return null;
	installed = redpill();
	return installed;
}

/** RedPill through @phala/aci-verifier: attested, TLS-pinned, receipts verified per answer. */
function redpill(): AiGateway {
	// One verified connection per process; refreshed when its identity expires.
	let conn: Promise<{
		aci: import('@phala/aci-verifier/runtime').AciConnection;
		client: import('openai').OpenAI;
	}> | null = null;
	const connect = async () => {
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
		return {
			aci,
			client: new OpenAI({ baseURL: aci.baseURL, apiKey: config.ai.apiKey, fetch: aci.fetch })
		};
	};
	return {
		async chat({ messages, tools, onDelta, toolChoice }) {
			if (!conn) conn = connect().catch((e) => ((conn = null), Promise.reject(e)));
			let { aci, client } = await conn;
			if (Date.now() >= aci.identity.expiresAt) {
				await aci.refresh();
				({ aci, client } = await conn);
			}
			// Streamed (I-33): the verifier hashes the raw SSE bytes as they pass, so the receipt
			// checked after the last chunk covers exactly what was streamed.
			const stream = await client.chat.completions.create({
				model: config.ai.model,
				// eslint-disable-next-line @typescript-eslint/no-explicit-any
				messages: messages as any,
				// eslint-disable-next-line @typescript-eslint/no-explicit-any
				tools: tools as any,
				...(toolChoice ? { tool_choice: toolChoice } : {}),
				stream: true
			});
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
