// I-200: the one place that decides which MCP server is live Maia City. The mod opens no
// connection of its own: it uses the live MCP the session already has (the account's Maia City
// connector, or any server that answers as live), so the agent and the mod share one sign-in, one
// set of tools and one MCP session (the wake keys on it, I-109). A server is recognised by what
// its search answers (env "live", api/mcp.ts), never by its name: the name is chosen per account
// and spelled per app (an id in the desktop app, claude_ai_<name> in the CLI).
// No claude-code imports: the gate (gates/mod-live-server.test.ts) runs this under bun test.

/** A search that matches no operation: the answer is only where the server runs (env) and who you are. */
export const PROBE = 'maia-live-probe';

export type LiveTool = { name: string };
export type LiveMcp = {
	tool: { list: () => Promise<readonly LiveTool[] | undefined> };
	mcp: {
		call: (
			server: string,
			tool: string,
			args?: Record<string, unknown>
		) => Promise<{ content?: readonly { type: string; text?: string }[] }>;
	};
};

/** Said where the person looks when the session reaches no live server. */
export const NO_LIVE =
	'no live Maia City MCP in this session: connect the Maia City connector (claude.ai, Settings, Connectors)';

/** The servers that serve both search and execute, by the name $.mcp.call takes, in list order. */
export function candidates(tools: readonly LiveTool[]): string[] {
	const names = new Set(tools.map((t) => t.name));
	return tools.flatMap((t) => {
		const server = /^mcp__(.+)__search$/.exec(t.name)?.[1];
		return server && names.has(executeTool(server)) ? [server] : [];
	});
}

/** The execute tool of a server, as the model and a tool.call hook name it. */
export function executeTool(server: string): string {
	return `mcp__${server}__execute`;
}

/** Where a server says it runs; null for a server that is no Maia City MCP or does not answer. */
async function envOf($: LiveMcp, server: string): Promise<string | null> {
	try {
		const r = await $.mcp.call(server, 'search', { query: PROBE });
		const body = JSON.parse(r.content?.find((c) => c.type === 'text')?.text ?? '{}');
		return typeof body?.env === 'string' ? body.env : null;
	} catch {
		return null; // another server's search, or one that is down, is simply not live
	}
}

/** The connected server that answers as live, by the name $.mcp.call takes; null when there is none. */
export async function findLive($: LiveMcp): Promise<string | null> {
	// A tool list that cannot be read yet has no live server in it: the next call looks again.
	const servers = candidates((await $.tool.list().catch(() => undefined)) ?? []);
	const envs = await Promise.all(servers.map((s) => envOf($, s)));
	return servers[envs.indexOf('live')] ?? null;
}
