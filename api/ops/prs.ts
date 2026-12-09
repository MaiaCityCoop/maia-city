// I-61: the facts of every open PR. I-220: GitHub's webhook stores them in pr_facts as they
// change; this reads them, and the board follows the same rows live (intent.live_prs).
import * as z from 'zod';
import type { PrFacts } from '../../src/lib/waiting';
import { defineOp } from './registry';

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
				 WHERE i.state IN ('idea', 'defined', 'working')`
			);
			return Object.fromEntries(rows.map((r) => [r.id, r.facts])) as Record<string, PrFacts>;
		}
	})
];
