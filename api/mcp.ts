// MCP on every environment: two tools over the ops registry.
//   search  → find operations (name, kind, role, description, input schema)
//   execute → run a JSON list of operation calls, in order, as the signed-in account
// No raw SQL, no code: agents can do exactly what the app can, with the same roles.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import * as z from 'zod';
import { getAdapters } from './adapters';
import { config } from './config';
import { buildInstructions } from './instructions';
import type { User } from './identity';
import { catalog, OpError, runOp } from './ops';

const text = (value: unknown) => ({
	content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }]
});

function server(user: User, instructions?: string) {
	const mcp = new McpServer(
		{ name: `maia-city-${config.env}`, version: '1.0.0' },
		instructions ? { instructions } : undefined
	);

	mcp.registerTool(
		'search',
		{
			title: 'Search operations',
			description: `Find the queries and mutations available in the "${config.env}" environment. Returns each operation's name, kind, required role and JSON input schema. You are ${user.name} with role "${user.role}" here.`,
			inputSchema: {
				query: z
					.string()
					.optional()
					.describe('Words to match in names/descriptions; omit to list all.')
			},
			annotations: { readOnlyHint: true }
		},
		async ({ query }) =>
			text({
				env: config.env,
				you: { name: user.name, role: user.role },
				operations: catalog(query)
			})
	);

	mcp.registerTool(
		'execute',
		{
			title: 'Execute operations',
			description:
				'Run operations from `search`, in order. Stops at the first error and reports it; earlier calls stay applied. Mutations return { id, txid }.',
			inputSchema: {
				calls: z
					.array(z.object({ op: z.string(), input: z.record(z.string(), z.unknown()).optional() }))
					.min(1)
					.max(20)
			}
		},
		async ({ calls }) => {
			const results: unknown[] = [];
			for (const [i, call] of calls.entries()) {
				try {
					results.push({
						op: call.op,
						ok: true,
						result: await runOp(call.op, call.input ?? {}, user)
					});
				} catch (e) {
					const error = e instanceof OpError ? e.code : 'internal';
					if (!(e instanceof OpError)) console.error(e);
					results.push({ op: call.op, ok: false, error });
					return { ...text({ results, stoppedAt: i }), isError: true };
				}
			}
			return text({ results });
		}
	);
	return mcp;
}

/**
 * Stateless streamable HTTP: a fresh server and transport per request. A session id is
 * issued at initialize (Mcp-Session-Id) but nothing is stored: clients send it back, and
 * it only says which conversation a trace record came from.
 */
export async function handleMcp(req: Request, user: User): Promise<Response> {
	if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
	const sent = req.headers.get('mcp-session-id');
	const session = sent && /^[\w.:-]{1,200}$/.test(sent) ? sent : null;
	const initialize = await isInitialize(req.clone());
	const issued = initialize && !session ? crypto.randomUUID() : null;
	// Instructions are built from live's global gates, only when a session starts.
	const instructions = initialize ? await buildInstructions(getAdapters(), user) : undefined;
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true
	});
	await server({ ...user, session: session ?? issued }, instructions).connect(transport);
	const res = await transport.handleRequest(req);
	if (!issued) return res;
	const headers = new Headers(res.headers);
	headers.set('mcp-session-id', issued);
	return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function isInitialize(req: Request): Promise<boolean> {
	const body = await req.json().catch(() => null);
	const msgs = Array.isArray(body) ? body : [body];
	return msgs.some(
		(m) => m && typeof m === 'object' && (m as { method?: string }).method === 'initialize'
	);
}
