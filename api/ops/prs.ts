// I-61: the facts of every open PR. I-220: GitHub's webhook stores them in pr_facts as they
// change; this reads them, and the board follows the same rows live (intent.live_prs).
import * as z from 'zod';
import type { PrFacts } from '../../src/lib/waiting';
import { IS_HOLDABLE } from '../intent-lifecycle';
import { intentId, intentKey } from './intents';
import { defineOp, one } from './registry';

export const prOps = [
	defineOp({
		name: 'intent.pr_status',
		kind: 'query',
		description:
			"What each intent's open PR waits on, by intent id: conflict, review (a person's approval), queued and checks, as GitHub's webhook last reported them (only live receives it).",
		input: z.object({}),
		run: async (ctx) => {
			// I-220: written by GitHub's webhook (and the reconcile pass's refresh), not asked of GitHub.
			const rows = await ctx.db.query<{ id: string; facts: PrFacts }>(
				`SELECT i.id, f.facts FROM intent i JOIN pr_facts f ON f.pr_number = i.pr_number
				 WHERE ${IS_HOLDABLE('i.state')}`
			);
			return Object.fromEntries(rows.map((r) => [r.id, r.facts])) as Record<string, PrFacts>;
		}
	}),
	// I-253: a worker waits on live, not on GitHub. Once a minute it asks what changed for its
	// intent since it last asked (its PR's checks, conflict and review as GitHub's webhook reported
	// them, its state, unread messages); GitHub is read only to learn why a check failed.
	defineOp({
		name: 'intent.changes',
		kind: 'query',
		description:
			"What changed for an intent since a time (since: the at of the last answer): its state, its PR's head and facts (checks, the judge among them, conflict, review) as GitHub's webhook last reported them, and its unread messages. changed is true on the first ask or when any of them moved. A worker asks this once a minute instead of polling GitHub.",
		input: z.object({ intent: intentKey, since: z.iso.datetime({ offset: true }).optional() }),
		run: async (ctx, { intent, since }) => {
			const id = await intentId(ctx, intent);
			const row = await one(
				ctx.db.query<Changes>(
					`SELECT now() AS at, i.state, i.state_since, i.pr_number, f.head_sha, f.facts,
				        f.updated_at AS facts_at,
				        (SELECT count(*)::int FROM inbox m WHERE m.intent_id = i.id AND m.read_at IS NULL) AS unread
				 FROM intent i LEFT JOIN pr_facts f ON f.pr_number = i.pr_number WHERE i.id = $1`,
					[id]
				)
			);
			const after = (t: string | Date | null) => !!t && (!since || +new Date(t) > +new Date(since));
			const changed = !since || after(row.state_since) || after(row.facts_at) || row.unread > 0;
			return { ...row, changed };
		}
	}),
	// I-319: one PR's snapshot as GitHub's webhook and the healing pass last stored it, null when
	// live holds none (a closed PR's row goes). A public repository's PR state, read by
	// scripts/wait-pr.ts through GET /pr/<number> instead of asking GitHub.
	defineOp({
		name: 'pipeline.pr',
		kind: 'query',
		description:
			"One PR's snapshot (head_sha, facts: checks, conflict, review, base) as live last stored it, or null when it holds none; public, for scripts/wait-pr.ts.",
		input: z.object({ pr: z.number().int().positive() }),
		run: async (ctx, { pr }) => {
			const [row] = await ctx.db.query<{
				head_sha: string | null;
				facts: PrFacts;
				updated_at: string;
			}>('SELECT head_sha, facts, updated_at FROM pr_facts WHERE pr_number = $1', [pr]);
			return row ?? null;
		}
	})
];

type Changes = {
	at: string;
	state: string;
	state_since: string;
	pr_number: number | null;
	head_sha: string | null;
	facts: PrFacts | null;
	facts_at: string | null;
	unread: number;
};
