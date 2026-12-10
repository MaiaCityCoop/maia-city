// I-68: the 'maia ci' check. CI's pass on main is recorded with the commit's tree, and a push to
// next carries it when its tree matches. Moved out of api/judge.ts (I-93): it writes no verdict
// or baseline, only ci_pass.
import type { CiClaims } from '../ci';
import { CI_CHECK_NAME } from '../forge';
import { send } from './forge-outbox';
import { OpError, type OpContext } from './registry';

/** The commit's git tree, asked of GitHub; never taken from the run. */
async function treeOf(ctx: OpContext, sha: string): Promise<string> {
	const forge = ctx.forge;
	if (!forge) throw new OpError(400, 'no_forge');
	// An unreadable commit is answered as unknown_commit just below.
	const c = await forge.commit(sha).catch(() => null);
	if (!c) throw new OpError(404, 'unknown_commit');
	return c.tree;
}

/** Posts 'maia ci' on a commit, through the App (I-68), by way of the outbox (I-249). */
async function postCi(ctx: OpContext, sha: string, pass: boolean, summary: string) {
	await send(ctx, {
		kind: 'check',
		check: {
			sha,
			name: CI_CHECK_NAME,
			conclusion: pass ? 'success' : 'failure',
			title: pass ? 'CI passed this tree on main' : 'CI has not passed this tree',
			summary
		}
	});
}

/**
 * I-68: CI passed on a push to main. The judge records the commit with the tree GitHub names for
 * it and posts 'maia ci' on it: the next promotion PR's head is exactly this commit.
 */
export async function recordCiPass(ctx: OpContext, ci: CiClaims) {
	const tree = await treeOf(ctx, ci.sha);
	await ctx.db.query(
		`INSERT INTO ci_pass (commit_sha, tree_sha, run_id) VALUES ($1, $2, $3)
		 ON CONFLICT (commit_sha) DO NOTHING`,
		[ci.sha, tree, ci.runId]
	);
	await postCi(ctx, ci.sha, true, `CI run ${ci.runId} passed ${ci.sha} on main (tree ${tree}).`);
	return { commit: ci.sha, tree };
}

/**
 * I-68: a push to next. When CI passed a main commit with the same tree, the judge posts 'maia ci'
 * success on this next commit (the live promotion PR's head); otherwise failure, with why.
 */
export async function carryCiPass(ctx: OpContext, ci: CiClaims) {
	const tree = await treeOf(ctx, ci.sha);
	const [hit] = await ctx.db.query<{ commit_sha: string }>(
		'SELECT commit_sha FROM ci_pass WHERE tree_sha = $1 ORDER BY at DESC LIMIT 1',
		[tree]
	);
	await postCi(
		ctx,
		ci.sha,
		!!hit,
		hit
			? `Same tree as ${hit.commit_sha}, which CI passed on main.`
			: `No CI pass on main has tree ${tree}.`
	);
	return { commit: ci.sha, tree, pass: !!hit, from: hit?.commit_sha ?? null };
}
