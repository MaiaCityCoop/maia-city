// Trust for the gate runner: GitHub Actions OIDC tokens. Only a run of the gate runner
// workflow taken from main, in this repository, may report measurements; the commit, ref
// and PR of a report always come from the verified token, never from the request body.
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { OpError } from './ops/registry';

export const CI_ISSUER = 'https://token.actions.githubusercontent.com';
export const CI_AUDIENCE = 'maia.city';
export const CI_REPOSITORY = 'MaiaCityCoop/maia.city';
export const CI_RUNNER_WORKFLOW = `${CI_REPOSITORY}/.github/workflows/gate-runner.yml@refs/heads/main`;
/** I-68: CI itself, from main, may report only that it passed on a push to main (ci.passed). */
export const CI_WORKFLOW = `${CI_REPOSITORY}/.github/workflows/ci.yml@refs/heads/main`;

/** I-133: the billing sync, from main only: it may ask for billing.sync and nothing else. */
export const CI_BILLING_WORKFLOW = `${CI_REPOSITORY}/.github/workflows/billing-sync.yml@refs/heads/main`;

/**
 * I-215, I-237: the needs-fixing sweep, from main, on its schedule, by hand or after a failed run
 * (workflow_run always runs main's copy): it may ask for cloud.pending and cloud.prs.
 */
export const CI_CLOUD_WORKFLOW = `${CI_REPOSITORY}/.github/workflows/needs-fixing.yml@refs/heads/main`;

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
	/** I-241: GitHub's run_attempt; a re-run keeps the run id and counts up. Absent means 1. */
	attempt?: number;
	/**
	 * I-68: 'ci' for ci.yml on main, 'billing' for the billing sync, 'cloud' for the needs-fixing sweep
	 * (I-215); absent for the gate runner.
	 */
	runner?: 'ci' | 'billing' | 'cloud';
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
	const sha = String(c.sha ?? '');
	const ref = String(c.ref ?? '');
	const runId = String(c.run_id ?? '');
	// I-241: only a token that names its attempt carries one; absent reads as the first.
	const attempt = c.run_attempt == null ? {} : { attempt: Math.max(1, Number(c.run_attempt) || 1) };
	// I-60: a run started by hand or on a schedule stands in for the push it replaces.
	const asPush = ['push', 'workflow_dispatch', 'schedule'].includes(String(c.event_name));
	const known = [CI_WORKFLOW, CI_RUNNER_WORKFLOW, CI_BILLING_WORKFLOW, CI_CLOUD_WORKFLOW];
	if (!known.includes(String(c.job_workflow_ref))) throw untrusted('workflow');
	if (!/^[0-9a-f]{40}$/.test(sha)) throw untrusted('sha');
	if (c.job_workflow_ref === CI_WORKFLOW) {
		if (!asPush || ref !== 'refs/heads/main') throw untrusted('event');
		return { sha, ref, pr: null, event: 'push', runId, branch: 'main', runner: 'ci' };
	}
	if (c.job_workflow_ref === CI_BILLING_WORKFLOW) {
		const asked = c.event_name === 'workflow_dispatch' || c.event_name === 'workflow_run';
		if (!asked || ref !== 'refs/heads/main') throw untrusted('event');
		return { sha, ref, pr: null, event: 'push', runId, branch: 'main', runner: 'billing' };
	}
	if (c.job_workflow_ref === CI_CLOUD_WORKFLOW) {
		const swept = ['schedule', 'workflow_dispatch', 'workflow_run'].includes(String(c.event_name));
		if (!swept || ref !== 'refs/heads/main') throw untrusted('event');
		return { sha, ref, pr: null, event: 'push', runId, branch: 'main', runner: 'cloud' };
	}
	if (c.event_name === 'pull_request') {
		const m = /^refs\/pull\/(\d+)\/merge$/.exec(ref);
		if (!m) throw untrusted('ref');
		return { sha, ref, pr: Number(m[1]), event: 'pull_request', runId, ...attempt };
	}
	// I-59: the merge queue tests a PR on a temporary branch of main named after it.
	const queued = /^refs\/heads\/gh-readonly-queue\/main\/pr-(\d+)-[0-9a-f]{40}$/.exec(ref);
	if (c.event_name === 'merge_group') {
		if (!queued) throw untrusted('ref');
		return { sha, ref, pr: Number(queued[1]), event: 'merge_group', runId, ...attempt };
	}
	const pushed = /^refs\/heads\/(main|next|live)$/.exec(ref);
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
