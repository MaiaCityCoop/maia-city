// The forge's two ways of calling GitHub's API as the App (I-53): a read or write that answers JSON,
// and a write that answers with no body. Shared by the forge (api/forge.ts) and the healing pass's
// GitHub side (api/forge-pipeline.ts, I-252).
import { egress } from './services';

export const API = 'https://api.github.com';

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
	if (!res.ok) throw new Error(`github ${path}: ${res.status}`);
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
	if (!res.ok) throw new Error(`github ${path}: ${res.status}`);
	return (await res.json()) as T;
}
