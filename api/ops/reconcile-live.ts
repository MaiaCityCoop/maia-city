// I-252: the pipeline heals itself from live. Neon's schedule calls /jobs/reconcile; live reads the
// facts through the forge (branch heads, open PRs, recent workflow runs) and each environment's
// served commit, plans with reconcile() (api/reconcile.ts), and sends each
// action through the outbox (I-249): merged by action, budgeted, retried, never a workflow woken to
// do it. An alarm (a promotion that cannot merge) is logged where it is seen. Then every open PR's
// snapshot it read is stored in pr_facts, in case a webhook delivery was lost (I-220, I-319), and swept for stalled work
// (I-259): a PR that needs its worker is labeled, a delegation whose draft never opened fired again.
// I-255: the pass also checks what reconcile.yml checked after each run: GitHub's rulesets against
// the repository's (api/rulesets.ts), and that live's bundle and next's were attested by deploy.yml
// on their branch for the commit they serve (api/provenance.ts). Each difference is an alarm; a
// read GitHub refuses or a next that does not answer is a warning, never drift.
import { BRANCHES, requiredOn } from '../checks';
import { config, NEXT_API_URL } from '../config';
import { getForge, type Forge } from '../forge';
import { log } from '../log';
import { verify, type Health } from '../provenance';
import { reconcile, type Action } from '../reconcile';
import { drift, wanted } from '../rulesets';
import { egress } from '../services';
import { sendAll } from './forge-outbox';
import { refreshOpen } from './github-events';
import type { OpContext } from './registry';
import { sweepAll } from './stall-sweep';

/** How long a branch or PR settles before a missing run counts; how long a run may hang. */
const GRACE_MS = 10 * 60_000;
const HUNG_MS = 45 * 60_000;

/** What next's /health says it serves, or null when it cannot say; live is this process. */
async function nextHealth(): Promise<Health | null> {
	// Unreachable: next says nothing, and the pass treats its commit as unknown.
	const res = await egress('environments', `${NEXT_API_URL}/health`).catch(() => null);
	if (!res?.ok) return null;
	// An answer that is not JSON says nothing either.
	return (await res.json().catch(() => null)) as Health | null;
}

/** I-255: GitHub's rulesets against the repository's; each difference an alarm. Counts them. */
async function checkRulesets(forge: Forge): Promise<number> {
	if (!forge.rulesets) return 0;
	const have = await forge.rulesets().catch((error: unknown) => {
		log('warn', 'reconcile.unchecked', { check: 'rulesets', error });
		return null;
	});
	if (!have) return 0;
	const found = drift(wanted(), have);
	for (const d of found) log('error', 'reconcile.alarm', { alarm: 'ruleset drift', drift: d });
	return found.length;
}

/** I-255: each environment's bundle against its attestations; each untraced one an alarm. */
async function checkProvenance(forge: Forge, served: { next: Health | null; live: Health }) {
	if (!forge.attestations) return 0;
	let unproven = 0;
	for (const branch of ['live', 'next'] as const) {
		const health = served[branch];
		if (!health) {
			log('warn', 'reconcile.unchecked', { check: 'provenance', branch, why: 'no /health' });
			continue;
		}
		const statements = health.bundle
			? await forge.attestations(health.bundle).catch((error: unknown) => {
					log('warn', 'reconcile.unchecked', { check: 'provenance', branch, error });
					return null;
				})
			: [];
		if (!statements) continue;
		const problems = verify(health, statements, branch);
		for (const p of problems) log('error', 'reconcile.alarm', { alarm: 'provenance', problem: p });
		unproven += problems.length ? 1 : 0;
	}
	return unproven;
}

/** One healing pass. Counts out: how many actions it planned and sent, and the alarms. */
export async function reconcileLive(ctx: OpContext) {
	const forge = getForge();
	if (!forge?.pipelineFacts) return { planned: 0, sent: 0, alarms: 0, refreshed: 0 };
	const next = await nextHealth();
	const live: Health = { commit: config.commit, bundle: config.bundle };
	const read = await forge.pipelineFacts();
	const facts = {
		...read,
		now: Date.now(),
		served: [
			// Unreachable: next's commit is unknown (null), and the pass redeploys it, as the script did.
			{ env: 'next' as const, commit: next?.commit ?? null },
			{ env: 'live' as const, commit: live.commit ?? null }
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
	// I-319: the open PRs the pass just read are pr_facts' fallback refresh: no second GitHub call.
	const refreshed = await refreshOpen(ctx, read.prs);
	const swept = await sweepAll(ctx);
	const drifted = await checkRulesets(forge);
	const unproven = await checkProvenance(forge, { next, live });
	return {
		planned: actions.length,
		sent,
		alarms: alarms.length,
		refreshed,
		drift: drifted,
		unproven,
		swept
	};
}
