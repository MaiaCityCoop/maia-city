// I-191: the one way out to a third party. egress(service, url, init) refuses a host the service
// does not declare (api/services/registry.ts), aborts each attempt after the service's timeout,
// retries only what is safe to repeat (GET, HEAD, or a request with an Idempotency-Key) on a
// network error, a 429 or a 5xx, with backoff and jitter (never sooner than a Retry-After the
// provider sent, I-224), and records each call's duration and outcome. It never logs a request's
// headers or body. RedPill's attested connection (api/ai.ts, api/asr.ts) is its own transport: it
// verifies the TEE and pins TLS end to end. G-222 holds this.
import { retry } from '../retry';
import { SERVICES, type ServiceName } from './registry';

export { SERVICES, type ServiceName } from './registry';

/** Hosts under the reserved .invalid domain never resolve: tests point clients at them. */
const TEST_HOST = /\.invalid$/;

/** Whether the service may reach this URL. */
export function allowed(service: ServiceName, url: URL): boolean {
	const { hosts } = SERVICES[service];
	// A data: URL carries its bytes inline: nothing leaves the process.
	if (url.protocol === 'data:' || TEST_HOST.test(url.hostname)) return true;
	if (hosts === 'public') return url.protocol === 'https:' || url.protocol === 'http:';
	return (
		url.protocol === 'https:' &&
		hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))
	);
}

const safeToRepeat = (init: RequestInit) =>
	['GET', 'HEAD'].includes((init.method ?? 'GET').toUpperCase()) ||
	new Headers(init.headers).has('idempotency-key');

/** A response worth another try: the service is busy or failing, not refusing the request. */
const retryable = (status: number) => status === 429 || status >= 500;

type Stat = { calls: number; failures: number; totalMs: number };
const stats = new Map<ServiceName, Stat>();

/** Calls, failures and time spent per service since this process started. */
export const egressStats = (): Record<string, Stat> =>
	Object.fromEntries([...stats].map(([k, v]) => [k, { ...v }]));

/** The caller's abort: thrown through retry() untouched, so it is not tried again. */
class Stop extends Error {
	constructor(public reason: unknown) {
		super('stopped');
	}
}

class Retryable extends Error {
	constructor(public response: Response) {
		super(`retryable ${response.status}`);
	}
}

/** Longest Retry-After we sit out: past it the caller is better off failing and coming back. */
const RETRY_AFTER_MAX_MS = 30_000;

/** A Retry-After header (seconds or an HTTP date) in milliseconds, capped; 0 when absent. */
export function retryAfterMs(res: Response, now = Date.now()): number {
	const h = res.headers.get('retry-after')?.trim();
	if (!h) return 0;
	const ms = /^\d+$/.test(h) ? Number(h) * 1000 : Date.parse(h) - now;
	return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), RETRY_AFTER_MAX_MS) : 0;
}

/** The third party's answer; throws when the host is not the service's or every attempt failed. */
export async function egress(
	service: ServiceName,
	url: string | URL,
	init: RequestInit = {}
): Promise<Response> {
	const target = new URL(url);
	if (!allowed(service, target))
		throw new Error(`egress: ${service} may not call ${target.protocol}//${target.hostname}`);
	const { timeoutMs, attempts } = SERVICES[service];
	const tries = safeToRepeat(init) ? attempts : 1;
	const started = performance.now();
	const stat = stats.get(service) ?? { calls: 0, failures: 0, totalMs: 0 };
	stats.set(service, stat);
	stat.calls++;
	// The provider's own Retry-After, when it sent one: no retry comes sooner than it asked.
	let wait = 0;
	try {
		return await retry(
			async (attempt) => {
				wait = 0;
				// The caller gave up: no attempt is started for it, and none is retried.
				if (init.signal?.aborted) throw new Stop(init.signal.reason);
				const timeout = AbortSignal.timeout(timeoutMs);
				const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
				// Read at call time, so a test that swaps globalThis.fetch is seen.
				const res = await globalThis.fetch(target, { ...init, signal });
				if (retryable(res.status) && attempt < tries) {
					wait = retryAfterMs(res);
					await res.body?.cancel();
					throw new Retryable(res);
				}
				if (!res.ok) stat.failures++;
				return res;
			},
			{ attempts: tries, baseMs: 250, maxMs: 4_000, minMs: () => wait }
		);
	} catch (e) {
		stat.failures++;
		throw e instanceof Stop ? e.reason : e;
	} finally {
		stat.totalMs += performance.now() - started;
	}
}
