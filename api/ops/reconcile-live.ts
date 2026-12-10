// I-252: the pipeline heals itself from live. Neon's schedule calls /jobs/reconcile; live reads the
// facts through the forge (branch heads, open PRs, recent workflow runs) and each environment's
// served commit, plans with the same reconcile() the script used (api/reconcile.ts), and sends each
// action through the outbox (I-249): merged by action, budgeted, retried, never a workflow woken to
// do it. An alarm (a promotion that cannot merge) is logged where it is seen. Then every open PR's
// facts are read again, in case a webhook delivery was lost (I-220), and swept for stalled work
// (I-259): a PR that needs its worker is labeled, a delegation whose draft never opened fired again.
import { BRANCHES, requiredOn } from '../checks';
import { config, NEXT_API_URL } from '../config';
import { getForge } from '../forge';
import { log } from '../log';
import { reconcile, type Action } from '../reconcile';
import { egress } from '../services';
import { sendAll } from './forge-outbox';
import { refreshOpen } from './github-events';
import type { OpContext } from './registry';
import { sweepAll } from './stall-sweep';

/** How long a branch or PR settles before a missing run counts; how long a run may hang. */
const GRACE_MS = 10 * 60_000;
const HUNG_MS = 45 * 60_000;

/** The commit next serves, or null when its /health cannot say; live is this process. */
async function servedNext(): Promise<string | null> {
	// Unreachable: next's commit is unknown (null), and the pass redeploys it, as the script did.
	const res = await egress('environments', `${NEXT_API_URL}/health`).catch(() => null);
	if (!res?.ok) return null;
	// An answer that is not JSON says no commit either.
	const health = (await res.json().catch(() => null)) as { commit?: string } | null;
	return health?.commit ?? null;
}

/** One healing pass. Counts out: how many actions it planned and sent, and the alarms. */
export async function reconcileLive(ctx: OpContext) {
	const read = getForge()?.pipelineFacts;
	if (!read) return { planned: 0, sent: 0, alarms: 0, refreshed: 0 };
	const facts = {
		...(await read()),
		now: Date.now(),
		served: [
			{ env: 'next' as const, commit: await servedNext() },
			{ env: 'live' as const, commit: config.commit }
		]
	};
	const required = Object.fromEntries(BRANCHES.map((b) => [b, requiredOn(b).map((c) => c.name)]));
	const actions = reconcile(facts, { graceMs: GRACE_MS, hungMs: HUNG_MS, required });
	const alarms = actions.filter((a) => a.do === 'alarm');
	for (const a of alarms) log('error', 'reconcile.alarm', { ...a });
	const heals = actions.filter((a): a is Exclude<Action, { do: 'alarm' }> => a.do !== 'alarm');
	const sent = await sendAll(
		ctx,
		heals.map((action) => ({ kind: 'heal' as const, action }))
	);
	const refreshed = await refreshOpen(ctx);
	const swept = await sweepAll(ctx);
	return { planned: actions.length, sent, alarms: alarms.length, refreshed, swept };
}
