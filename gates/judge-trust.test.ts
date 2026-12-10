// G-1 The judge accepts only trusted reports. A gate source: stored on live by hash.
import { beforeAll, expect, test } from 'bun:test';
import {
	createLocalJWKSet,
	exportJWK,
	generateKeyPair,
	SignJWT,
	type JWK,
	type JWTVerifyGetKey
} from 'jose';
import { CI_AUDIENCE, CI_ISSUER, CI_RUNNER_WORKFLOW, verifyCiToken } from '../api/ci';

let sign: (
	claims: Record<string, unknown>,
	opts?: { iss?: string; aud?: string }
) => Promise<string>;
let keys: JWTVerifyGetKey;

beforeAll(async () => {
	const { publicKey, privateKey } = await generateKeyPair('RS256');
	const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
	keys = createLocalJWKSet({ keys: [jwk] });
	sign = (claims, opts = {}) =>
		new SignJWT(claims)
			.setProtectedHeader({ alg: 'RS256', kid: 'k1' })
			.setIssuer(opts.iss ?? CI_ISSUER)
			.setAudience(opts.aud ?? CI_AUDIENCE)
			.setIssuedAt()
			.setExpirationTime('5m')
			.sign(privateKey);
});

const sha = 'a'.repeat(40);
const good = {
	repository: 'MaiaCityCoop/maia.city',
	job_workflow_ref: CI_RUNNER_WORKFLOW,
	event_name: 'pull_request',
	ref: 'refs/pull/61/merge',
	sha,
	run_id: '1'
};
const verify = async (claims: Record<string, unknown>, opts?: { iss?: string; aud?: string }) =>
	verifyCiToken(`Bearer ${await sign(claims, opts)}`, keys);

test('a run of the pinned runner on a PR or on main is trusted, with commit and PR from the token', async () => {
	expect(await verify(good)).toEqual({
		sha,
		ref: 'refs/pull/61/merge',
		pr: 61,
		event: 'pull_request',
		runId: '1'
	});
	expect((await verify({ ...good, event_name: 'push', ref: 'refs/heads/main' })).pr).toBeNull();
});

test('everything else is refused', async () => {
	const refused: (() => Promise<unknown>)[] = [
		() => verifyCiToken(undefined, keys),
		() => verifyCiToken('Bearer not-a-token', keys),
		() => verify(good, { iss: 'https://evil.example' }),
		() => verify(good, { aud: 'someone-else' }),
		() => verify({ ...good, repository: 'someone/fork' }),
		() =>
			verify({
				...good,
				job_workflow_ref:
					'MaiaCityCoop/maia.city/.github/workflows/gate-runner.yml@refs/pull/61/merge'
			}),
		() =>
			verify({
				...good,
				job_workflow_ref: 'MaiaCityCoop/maia.city/.github/workflows/other.yml@refs/heads/main'
			}),
		() => verify({ ...good, event_name: 'workflow_dispatch' }),
		() => verify({ ...good, event_name: 'push', ref: 'refs/heads/feature' }),
		() => verify({ ...good, ref: 'refs/heads/main' }),
		() => verify({ ...good, sha: 'short' })
	];
	for (const r of refused) await expect(r()).rejects.toThrow(/untrusted/);
});
