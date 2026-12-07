// Trust for the gate runner: GitHub Actions OIDC tokens. Only a run of the gate runner
// workflow taken from main, in this repository, may report measurements; the commit, ref
// and PR of a report always come from the verified token, never from the request body.
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { OpError } from './ops/registry';

export const CI_ISSUER = 'https://token.actions.githubusercontent.com';
export const CI_AUDIENCE = 'maia.city';
export const CI_REPOSITORY = 'MaiaCityCoop/maia.city';
export const CI_RUNNER_WORKFLOW = `${CI_REPOSITORY}/.github/workflows/gate-runner.yml@refs/heads/main`;

export type CiClaims = {
	/** The commit the run checked out: for a PR the merge commit, for main the pushed commit. */
	sha: string;
	ref: string;
	/** The PR number for pull_request and merge-queue runs, null on pushes. */
	pr: number | null;
	/** merge_group: GitHub's merge queue tests the PR on top of main (I-59). */
	event: 'pull_request' | 'push' | 'merge_group';
	/** For pushes: which long-lived branch moved. */
	branch?: 'main' | 'next' | 'live';
	runId: string;
};

let keys: JWTVerifyGetKey = createRemoteJWKSet(new URL(`${CI_ISSUER}/.well-known/jwks`), {
	cacheMaxAge: 10 * 60_000
});

/** Tests only: verify tokens against local keys instead of GitHub's. */
export function useCiKeys(getKey: JWTVerifyGetKey) {
	keys = getKey;
}

const untrusted = (why: string) => new OpError(401, `untrusted: ${why}`);

/** Verifies a GitHub OIDC token and returns what it proves, or throws 401 with the reason. */
export async function verifyCiToken(authorization: string | undefined): Promise<CiClaims> {
	const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
	if (!token) throw untrusted('no token');
	let c: Record<string, unknown>;
	try {
		({ payload: c } = await jwtVerify(token, keys, { issuer: CI_ISSUER, audience: CI_AUDIENCE }));
	} catch {
		throw untrusted('bad signature, issuer, audience or expiry');
	}
	if (c.repository !== CI_REPOSITORY) throw untrusted('repository');
	if (c.job_workflow_ref !== CI_RUNNER_WORKFLOW) throw untrusted('workflow');
	const sha = String(c.sha ?? '');
	if (!/^[0-9a-f]{40}$/.test(sha)) throw untrusted('sha');
	const ref = String(c.ref ?? '');
	const runId = String(c.run_id ?? '');
	if (c.event_name === 'pull_request') {
		const m = /^refs\/pull\/(\d+)\/merge$/.exec(ref);
		if (!m) throw untrusted('ref');
		return { sha, ref, pr: Number(m[1]), event: 'pull_request', runId };
	}
	// I-59: the merge queue tests a PR on a temporary branch of main named after it.
	const queued = /^refs\/heads\/gh-readonly-queue\/main\/pr-(\d+)-[0-9a-f]{40}$/.exec(ref);
	if (c.event_name === 'merge_group') {
		if (!queued) throw untrusted('ref');
		return { sha, ref, pr: Number(queued[1]), event: 'merge_group', runId };
	}
	const pushed = /^refs\/heads\/(main|next|live)$/.exec(ref);
	// I-60: a run started by hand or on a schedule stands in for the push it replaces.
	const asPush = ['push', 'workflow_dispatch', 'schedule'].includes(String(c.event_name));
	if (asPush && pushed)
		return {
			sha,
			ref,
			pr: null,
			event: 'push',
			runId,
			branch: pushed[1] as 'main' | 'next' | 'live'
		};
	throw untrusted('event');
}
