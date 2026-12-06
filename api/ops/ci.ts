// What the gate runner may call (role 'ci', reached only through runCiOp with a verified
// GitHub OIDC token): which gates to run, their sources by hash, and reports to the judge.
import * as z from 'zod';
import { judgeReport } from '../judge';
import { defineOp, OpError } from './registry';

/** v0 runs these runners in CI; review, proof and manual gates are judged elsewhere. */
const RUNNABLE = ['test', 'metric'];

export const ciOps = [
	defineOp({
		name: 'gate.plan',
		kind: 'query',
		role: 'ci',
		mcp: false,
		description:
			"The gates to run for the token's run: on a PR, its intent's required gates plus the active global ones; on main, the global gates plus the gates of delivered intents (merged, testing, proposal, live). Gates of intents still being built are written first and fail until they ship, so main does not run them.",
		input: z.object({}),
		run: async (ctx) => {
			const ci = ctx.ci!;
			const [intent] =
				ci.pr != null
					? await ctx.db.query<{ id: string; seq: string }>(
							'SELECT id, seq FROM intent WHERE pr_number = $1',
							[ci.pr]
						)
					: [];
			const gates = await ctx.db.query(
				`SELECT g.id AS gate_id, 'G-' || g.seq AS name, g.title, g.def_hash, d.runner, d.spec, d.rule, d.source_hash
				 FROM gate g JOIN gate_def d ON d.def_hash = g.def_hash
				 WHERE g.state = 'active' AND d.runner = ANY($3::text[])
				   AND (g.scope = 'global'
				        OR g.id IN (SELECT to_id FROM ref WHERE from_id = $2 AND rel = 'requires')
				        OR ($1 AND g.id IN (
				              SELECT r.to_id FROM ref r JOIN intent i ON i.id = r.from_id
				              WHERE r.rel = 'requires' AND i.state IN ('merged', 'testing', 'proposal', 'live'))))
				 ORDER BY g.seq`,
				[ci.event === 'push', intent?.id ?? null, RUNNABLE]
			);
			return {
				commit: ci.sha,
				ref: ci.ref,
				pr: ci.pr,
				intent: intent ? `I-${intent.seq}` : null,
				gates
			};
		}
	}),
	defineOp({
		name: 'gate.source',
		kind: 'query',
		role: 'ci',
		mcp: false,
		description: "A gate version's source, by its hash, as base64.",
		input: z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/) }),
		run: async (ctx, { hash }) => {
			const [known] = await ctx.db.query('SELECT 1 FROM gate_def WHERE source_hash = $1', [hash]);
			if (!known) throw new OpError(404, 'not_found');
			const bytes = await ctx.files.get(`blobs/${hash}`);
			if (!bytes) throw new OpError(404, 'not_found');
			return { hash, base64: Buffer.from(bytes).toString('base64') };
		}
	}),
	defineOp({
		name: 'gate.report',
		kind: 'mutation',
		role: 'ci',
		mcp: false,
		description:
			"Report one gate's measurement for the token's commit; the judge returns the verdict.",
		input: z.object({
			gate_id: z.uuid(),
			def_hash: z.string().regex(/^[0-9a-f]{64}$/),
			value: z.number(),
			ms: z.number().int().min(0).optional(),
			log: z.string().max(2_000_000).optional()
		}),
		run: (ctx, r) => judgeReport(ctx, ctx.ci!, r)
	})
];
