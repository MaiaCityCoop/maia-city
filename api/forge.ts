// The judge's voice on GitHub (I-53): it posts the required check 'maia judge' itself, through
// the GitHub App, so a PR cannot fake it by renaming a job in its own workflow. Behind one seam:
// on live the App's key signs a JWT for an installation token; tests install a recorder.
import { createPrivateKey } from 'node:crypto';
import { SignJWT } from 'jose';
import { config } from './config';

export const CHECK_NAME = 'maia judge';

export type Check = {
	sha: string;
	name: string;
	conclusion: 'success' | 'failure';
	title: string;
	summary: string;
};
export type Forge = { check(c: Check): Promise<void> };

let installed: Forge | null = null;

/** Tests (and only tests) swap the forge. */
export function setForge(f: Forge | null) {
	installed = f;
}

/** The forge, or null where no App key is set (everywhere but live). */
export function getForge(): Forge | null {
	if (installed) return installed;
	if (!config.github.appId || !config.github.privateKey) return null;
	installed = appForge(config.github.appId, config.github.privateKey, config.github.repository);
	return installed;
}

const API = 'https://api.github.com';

async function gh<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
	const res = await fetch(`${API}${path}`, {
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

function appForge(appId: string, pem: string, repo: string): Forge {
	// App keys come as PKCS#1; node:crypto reads both PKCS#1 and PKCS#8.
	const key = createPrivateKey(pem.replace(/\\n/g, '\n'));
	const appJwt = () => {
		const now = Math.floor(Date.now() / 1000);
		return new SignJWT({})
			.setProtectedHeader({ alg: 'RS256' })
			.setIssuer(appId)
			.setIssuedAt(now - 60)
			.setExpirationTime(now + 540)
			.sign(key);
	};
	const installationToken = async () => {
		const jwt = await appJwt();
		const inst = await gh<{ id: number }>(`/repos/${repo}/installation`, jwt);
		const t = await gh<{ token: string }>(`/app/installations/${inst.id}/access_tokens`, jwt, {
			method: 'POST'
		});
		return t.token;
	};
	return {
		async check(c) {
			await gh(`/repos/${repo}/check-runs`, await installationToken(), {
				method: 'POST',
				body: JSON.stringify({
					name: c.name,
					head_sha: c.sha,
					status: 'completed',
					conclusion: c.conclusion,
					output: { title: c.title, summary: c.summary.slice(0, 60_000) }
				})
			});
		}
	};
}
