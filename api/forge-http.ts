// The forge's two ways of calling GitHub's API as the App (I-53): a read or write that answers JSON,
// and a write that answers with no body. Shared by the forge (api/forge.ts) and the healing pass's
// GitHub side (api/forge-pipeline.ts, I-252).
import { egress } from './services';

export const API = 'https://api.github.com';

/**
 * I-402: the error of a GitHub call that failed, saying what kind of failure it is. GitHub answers
 * 403 both to 'slow down' (a rate limit: retry-after, x-ratelimit-remaining 0, or a message about a
 * rate limit) and to 'never' (a refusal, such as 'Resource not accessible by integration' when the
 * App lacks a permission); the outbox pauses the lane for the first and parks the write for the
 * second (api/outbox/failure.ts).
 */
export async function githubError(path: string, res: Response): Promise<Error> {
	const message = await res
		.json()
		.then((b) => String((b as { message?: unknown })?.message ?? ''))
		.catch(() => '');
	if (res.status !== 403)
		return new Error(`github ${path}: ${res.status}${message ? ` ${message}` : ''}`);
	const limited =
		res.headers.has('retry-after') ||
		res.headers.get('x-ratelimit-remaining') === '0' ||
		/rate limit/i.test(message);
	return new Error(`github ${path}: 403 ${limited ? 'rate limited' : `refused: ${message}`}`);
}

/** A GitHub write that answers with no body (204, 201, 202): only its status is checked. */
export async function ghWrite(path: string, token: string, method: string, body?: unknown) {
	const res = await egress('github', `${API}${path}`, {
		method,
		headers: {
			accept: 'application/vnd.github+json',
			authorization: `Bearer ${token}`,
			'x-github-api-version': '2022-11-28',
			'content-type': 'application/json'
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	if (!res.ok) throw await githubError(path, res);
}

export async function gh<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
	const res = await egress('github', `${API}${path}`, {
		...init,
		headers: {
			accept: 'application/vnd.github+json',
			authorization: `Bearer ${token}`,
			'x-github-api-version': '2022-11-28',
			'content-type': 'application/json'
		}
	});
	if (!res.ok) throw await githubError(path, res);
	return (await res.json()) as T;
}
