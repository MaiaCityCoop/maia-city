// I-61: the facts of every open PR, read from GitHub when the board asks. Nothing is stored:
// GitHub stays the one source of a PR's state.
import * as z from 'zod';
import type { PrFacts } from '../../src/lib/waiting';
import { getForge } from '../forge';
import { defineOp } from './registry';

export const prOps = [
	defineOp({
		name: 'intent.pr_status',
		kind: 'query',
		role: 'admin',
		description:
			"What each intent's open PR waits on, by intent id: conflict, review (a person's approval), queued and checks. Empty where GitHub cannot be read (only live can).",
		input: z.object({}),
		run: async (ctx) => {
			const open = await ctx.db.query<{ id: string; pr_number: number }>(
				`SELECT i.id, i.pr_number::int AS pr_number FROM intent i
				 WHERE i.pr_number IS NOT NULL AND i.state IN ('idea', 'defined', 'working')`
			);
			const forge = getForge();
			const status: Record<string, PrFacts> = {};
			if (!forge || !open.length) return status;
			const pulls = await forge.pulls(open.map((i) => i.pr_number)).catch((e) => {
				console.warn(`intent.pr_status: ${e instanceof Error ? e.message : e}`);
				return {} as Record<number, PrFacts>;
			});
			for (const i of open) {
				const facts = pulls[i.pr_number];
				if (facts) status[i.id] = facts;
			}
			return status;
		}
	})
];
