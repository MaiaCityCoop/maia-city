// I-24: next's red signal. A few checks against a deployed (or locally started) API that need
// no account: it is healthy and serves the expected commit, the MCP challenges for live's
// OAuth sign-in, and ops refuse a request without a token. Returns the names that failed.
import { retry } from '../api/retry';

/** Each check returns true, or why it failed. */
type Check = { name: string; run: (url: string, sha: string) => Promise<true | string> };

const timeout = () => AbortSignal.timeout(10_000);

const CHECKS: Check[] = [
	{
		name: 'health',
		run: async (url, sha) => {
			const r = await fetch(`${url}/health`, { signal: timeout() });
			const h = (await r.json()) as { ok?: boolean; commit?: string | null };
			return (r.ok && h.ok === true && h.commit === sha) || `${r.status} ${JSON.stringify(h)}`;
		}
	},
	{
		name: 'mcp',
		run: async (url) => {
			const r = await fetch(`${url}/mcp`, { method: 'POST', signal: timeout() });
			const challenge = r.headers.get('www-authenticate') ?? '';
			return (
				(r.status === 401 && challenge.includes('oauth-protected-resource')) ||
				`${r.status} www-authenticate="${challenge}"`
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
			return r.status === 401 || `${r.status}`;
		}
	}
];

/**
 * The names of the checks that failed. A deployed environment may still be settling (an
 * instance starting, or one still serving the old commit), so `attempts` > 1 re-runs a failed
 * check with backoff and jitter (first wait up to `waitMs`, never more than `maxWaitMs`) and counts
 * it failed only if it never passes. Reasons go to `log`.
 */
export async function smoke(
	url: string,
	sha: string,
	opts: {
		attempts?: number;
		waitMs?: number;
		maxWaitMs?: number;
		log?: (m: string) => void;
		/** Injected in tests; the retry helper's own otherwise. */
		sleep?: (ms: number) => Promise<void>;
	} = {}
): Promise<string[]> {
	const { attempts = 1, waitMs = 10_000, maxWaitMs = 4 * waitMs, log = () => {}, sleep } = opts;
	const failed: string[] = [];
	for (const c of CHECKS) {
		const passed = await retry(
			async (n) => {
				const r = await c.run(url, sha).catch((e: Error) => e.message || String(e));
				if (r === true) return true;
				log(`smoke ${c.name} failed (attempt ${n}/${attempts}): ${r}`);
				throw new Error(r);
			},
			{ attempts, baseMs: waitMs, maxMs: maxWaitMs, sleep }
			// a check that never passes is named in failed below
		).catch(() => false);
		if (!passed) failed.push(c.name);
	}
	return failed;
}

/**
 * I-222: how many runtime invariants broke in the instance answering `url`'s /health, read after
 * the smoke run so its requests count. Throws when /health does not answer a count.
 */
export async function invariantCount(url: string): Promise<number> {
	const r = await fetch(`${url}/health`, { signal: timeout() });
	const h = (await r.json()) as { invariants?: unknown };
	if (!r.ok || typeof h.invariants !== 'number') throw new Error(`/health: no invariant count`);
	return h.invariants;
}
