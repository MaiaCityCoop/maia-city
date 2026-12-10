// I-215, I-237, I-259: when an intent's PR needs its worker again. One rule, read by live's stall
// sweep (api/ops/stall-sweep.ts), which fires the worker's task for it (I-285).
import { CHECK } from './checks';

export const PERSON = 'needs-person';
/** A worker silent this long on a draft is gone; one woken this recently is left alone. */
export const QUIET_MS = 60 * 60_000;
const FAILED = ['failure', 'timed_out', 'cancelled', 'action_required'];
/** needs()'s reasons other than a failed check (that one names the check), for whoever sorts them. */
export const WHY = {
	conflict: 'it conflicts with main',
	review: 'a review asked for changes',
	quiet: 'its worker went quiet'
} as const;

/** What the sweep knows of one PR. */
export type PrFacts = {
	number: number;
	draft: boolean;
	labels: string[];
	mergeable: string | null;
	pushedAt: string;
	/** When live last fired the intent's worker (a start or a wake); null: never. */
	wokenAt: string | null;
	checks: { name: string; conclusion: string | null; output?: { title?: string | null } }[];
	changesRequested: boolean;
	/** The intent live links to this PR and whether a session holds its claim; null: none. */
	intent: Linked | null;
};

/** What live says of one PR's intent. */
export type Linked = { name: string; held: boolean };

/**
 * The judge's title when only the intent's open todos hold it (api/ops/ci.ts writes it), or
 * (I-298) gates activated since the run planned, which live re-runs by itself.
 */
const OPEN_ONLY =
	/^0 failed, 0 not reported, (?:[1-9]\d* open(?:, \d+ activated since)?|0 open, [1-9]\d* activated since)$/;

/** A judge red only because the intent's todos are open or a re-run is due: every gate passed (I-225). */
const openWorkOnly = (c: PrFacts['checks'][number]) =>
	c.name === CHECK.judge.name && OPEN_ONLY.test(c.output?.title ?? '');

/**
 * Why the PR needs its worker again, or null when it does not:
 *   - a check of its head commit failed (CI, the gates, the judge's own check), except a judge red
 *     only for the intent's open todos: that is the worker's own work in progress (I-225);
 *   - it no longer merges into main (a conflict);
 *   - its last review asked for changes;
 *   - its worker went quiet: nothing pushed for an hour while it is still a draft or its judge
 *     waits only on open todos (a fire that was skipped, a session that ended early).
 * A PR nobody links, one a session holds, one that waits on a person (needs-person) and one whose
 * worker was fired within the hour are left alone.
 */
export function needs(pr: PrFacts, now: number): string | null {
	if (!pr.intent || pr.intent.held || pr.labels.includes(PERSON)) return null;
	if (pr.wokenAt && now - Date.parse(pr.wokenAt) < QUIET_MS) return null;
	const red = pr.checks.filter((c) => FAILED.includes(c.conclusion ?? ''));
	const failed = red.find((c) => !openWorkOnly(c));
	if (failed) return `${failed.name} ${failed.conclusion}`;
	if (pr.mergeable === 'dirty') return WHY.conflict;
	if (pr.changesRequested) return WHY.review;
	const waits = pr.draft || red.length > 0;
	if (waits && now - Date.parse(pr.pushedAt) > QUIET_MS) return WHY.quiet;
	return null;
}
