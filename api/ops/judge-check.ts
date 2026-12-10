// I-166: the 'maia judge' check follows the intent's open work. The judge posts it when a PR's
// gate run finishes (gate.finish); a todo ticked or dropped after that never reached it, so PRs
// with every gate green merged showing a red check (#351, #390, #395 on 2026-12-08: '0 failed,
// 0 not reported, 1 open'). Now every change to an intent's todos posts the check again from the
// PR's last finished run: same plan and verdicts, the open work as it stands now.
import type { CiClaims } from '../ci';
import { BUILDING, IS_OPEN, STATE_IN } from '../intent-lifecycle';
import type { OpContext } from './registry';

type LastRun = { run_id: string; commit_sha: string; ref: string; pr: number; head_sha: string };

/** The newest finished gate run of the PR an intent is being built in, or null. */
async function lastRun(ctx: OpContext, intent: string) {
	const [row] = await ctx.db.query<LastRun>(
		`SELECT p.run_id, p.commit_sha, p.ref, p.pr, p.head_sha FROM run_plan p
		 JOIN intent i ON i.pr_number = p.pr
		 WHERE i.id = $1 AND ${IS_OPEN('i.state')} AND p.head_sha IS NOT NULL
		 ORDER BY p.finished_at DESC LIMIT 1`,
		[intent]
	);
	return row ?? null;
}

/** Posts the judge check of the intent's PR again; null when it has no finished run. */
export async function recheck(ctx: OpContext, intent: string) {
	const run = await lastRun(ctx, intent);
	if (!run) return null;
	const ci: CiClaims = {
		sha: run.commit_sha,
		ref: run.ref,
		pr: run.pr,
		event: 'pull_request',
		runId: run.run_id
	};
	// ci.ts imports the intents module, which calls this: load it when it is needed.
	const { finish } = await import('./ci');
	return finish(ctx, ci, run.head_sha);
}

/** After a todo changed: post the check again for each intent it belongs to; never fails the op. */
export async function recheckTodo(ctx: OpContext, todo: string) {
	const owners = await ctx.db.query<{ id: string }>(
		`SELECT r.from_id AS id FROM ref r JOIN intent i ON i.id = r.from_id
		 WHERE r.to_id = $1 AND r.rel = 'todo'`,
		[todo]
	);
	// One owner's recheck failing must not stop the others; the next run rechecks it.
	for (const o of owners) await recheck(ctx, o.id).catch(() => null);
}

/**
 * I-298: a merge changed the active gates, so every other open PR's last green may no longer
 * cover them: post each check again (finish turns it red and re-runs a run that misses one).
 */
export async function recheckOpen(ctx: OpContext, merged: number) {
	const open = await ctx.db.query<{ id: string }>(
		`SELECT id FROM intent WHERE pr_number IS NOT NULL AND pr_number <> $1
		 AND ${STATE_IN('state', BUILDING)}`,
		[merged]
	);
	// One PR's recheck failing must not stop the others; its next run judges it anyway.
	for (const o of open) await recheck(ctx, o.id).catch(() => null);
}
