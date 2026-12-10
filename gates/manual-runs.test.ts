// I-60: a lost push is made good by starting the run again. CI and the gates can be started by
// hand (workflow_dispatch); their nightly run is dispatched too, by live's nightly actor (I-320),
// not a schedule of their own. The judge trusts such a run of the pinned
// runner exactly like the push it stands in for: on main, next and live only, PR null, the
// branch from the ref. A dispatch on any other ref is refused.
import { beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
	createLocalJWKSet,
	exportJWK,
	generateKeyPair,
	SignJWT,
	type JWK,
	type JWTVerifyGetKey
} from 'jose';
import { CI_AUDIENCE, CI_ISSUER, CI_RUNNER_WORKFLOW, verifyCiToken } from '../api/ci';

let sign: (claims: Record<string, unknown>) => Promise<string>;
let keys: JWTVerifyGetKey;
beforeAll(async () => {
	const { publicKey, privateKey } = await generateKeyPair('RS256');
	const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
	keys = createLocalJWKSet({ keys: [jwk] });
	sign = (claims) =>
		new SignJWT(claims)
			.setProtectedHeader({ alg: 'RS256', kid: 'k1' })
			.setIssuer(CI_ISSUER)
			.setAudience(CI_AUDIENCE)
			.setIssuedAt()
			.setExpirationTime('5m')
			.sign(privateKey);
});

const sha = 'b'.repeat(40);
const run = (event_name: string, ref: string) => ({
	repository: 'MaiaCityCoop/maia.city',
	job_workflow_ref: CI_RUNNER_WORKFLOW,
	event_name,
	ref,
	sha,
	run_id: '7'
});
const verify = async (c: Record<string, unknown>) => verifyCiToken(`Bearer ${await sign(c)}`, keys);
const on = (file: string) =>
	(
		Bun.YAML.parse(
			readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8')
		) as {
			on: Record<string, unknown>;
		}
	).on;

test('CI and the gates can be started by hand, and keep no schedule of their own', () => {
	for (const file of ['ci.yml', 'gates.yml']) {
		const triggers = on(file);
		expect(Object.keys(triggers)).toContain('workflow_dispatch');
		expect(Object.keys(triggers)).not.toContain('schedule');
	}
});

test('the judge trusts a dispatched or scheduled run of the runner on main, next and live', async () => {
	for (const event_name of ['workflow_dispatch', 'schedule'])
		for (const branch of ['main', 'next', 'live'])
			expect(await verify(run(event_name, `refs/heads/${branch}`))).toMatchObject({
				sha,
				ref: `refs/heads/${branch}`,
				pr: null,
				branch,
				runId: '7'
			});
});

test('a dispatched run anywhere else is refused', async () => {
	for (const ref of ['refs/heads/feature', 'refs/pull/9/merge', 'refs/tags/v1', 'refs/heads/main2'])
		await expect(verify(run('workflow_dispatch', ref))).rejects.toThrow('untrusted');
	await expect(verify(run('repository_dispatch', 'refs/heads/main'))).rejects.toThrow('untrusted');
});
