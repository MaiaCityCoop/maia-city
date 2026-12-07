// I-24: next's red signal. A few checks against a deployed (or locally started) API that need
// no account: it is healthy and serves the expected commit, the MCP challenges for live's
// OAuth sign-in, and ops refuse a request without a token. Returns the names that failed.
type Check = { name: string; run: (url: string, sha: string) => Promise<boolean> };

const timeout = () => AbortSignal.timeout(10_000);

const CHECKS: Check[] = [
	{
		name: 'health',
		run: async (url, sha) => {
			const r = await fetch(`${url}/health`, { signal: timeout() });
			const h = (await r.json()) as { ok?: boolean; commit?: string | null };
			return r.ok && h.ok === true && h.commit === sha;
		}
	},
	{
		name: 'mcp',
		run: async (url) => {
			const r = await fetch(`${url}/mcp`, { method: 'POST', signal: timeout() });
			return (
				r.status === 401 &&
				(r.headers.get('www-authenticate') ?? '').includes('oauth-protected-resource')
			);
		}
	},
	{
		name: 'ops_need_a_token',
		run: async (url) => {
			const r = await fetch(`${url}/api/op/intent.list`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: '{}',
				signal: timeout()
			});
			return r.status === 401;
		}
	}
];

export async function smoke(url: string, sha: string): Promise<string[]> {
	const failed: string[] = [];
	for (const c of CHECKS) {
		const ok = await c.run(url, sha).catch(() => false);
		if (!ok) failed.push(c.name);
	}
	return failed;
}
