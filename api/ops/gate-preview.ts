// I-268: what a session reads to judge its PR's gates before it pushes (bun run gates:changed).
// The plan is gate.plan's own rule (plannedGates, then the intent's proposed versions laid over
// the active ones); a person asks it by intent, since only CI holds the token gate.plan needs.
import * as z from 'zod';
import { changesOf, overlay } from './gate-changes';
import { plannedGates, RUNNABLE } from './gates';
import { intentId, intentKey } from './intents';
import { defineOp } from './registry';

export const previewOps = [
	defineOp({
		name: 'gate.preview',
		kind: 'query',
		description:
			"I-268: the gates the intent's PR will measure (as gate.plan plans them: active global gates, delivered intents' gates and its own, with its proposed versions laid over the active ones), each with what the judge holds it to: rule, tolerance, baseline (null when none) and main, main's last value at that version (the PR's merge base, judged by the PR's own change). Save the answer as JSON and run `bun run gates:changed <file>` to measure and judge them locally before pushing.",
		input: z.object({ intent: intentKey }),
		run: async (ctx, input) => {
			const id = await intentId(ctx, input.intent);
			const [{ seq }] = await ctx.db.query<{ seq: string }>(
				'SELECT seq FROM intent WHERE id = $1',
				[id]
			);
			type Planned = { gate_id: string; def_hash: string };
			const active = (await plannedGates(ctx, id)) as Planned[];
			const gates = await overlay(ctx, active, await changesOf(ctx, id), RUNNABLE);
			const held = await ctx.db.query<{
				gate_id: string;
				tolerance: number;
				baseline: number | null;
				main: number | null;
			}>(
				`SELECT u.gate_id, d.tolerance,
				        (SELECT b.value FROM baseline b WHERE b.gate_id = u.gate_id
				          ORDER BY b.at DESC LIMIT 1) AS baseline,
				        (SELECT v.value FROM verdict v
				          WHERE v.gate_id = u.gate_id AND v.def_hash = u.def_hash AND v.ref = 'refs/heads/main'
				          ORDER BY v.at DESC, v.xmin::text::bigint DESC LIMIT 1) AS main
				 FROM unnest($1::uuid[], $2::text[]) AS u(gate_id, def_hash)
				 JOIN gate_def d ON d.gate_id = u.gate_id AND d.def_hash = u.def_hash`,
				[gates.map((g) => g.gate_id), gates.map((g) => g.def_hash)]
			);
			const num = (v: number | string | null) => (v == null ? null : Number(v));
			const byId = new Map(held.map((h) => [h.gate_id, h]));
			return {
				intent: `I-${seq}`,
				gates: gates.map((g) => {
					const h = byId.get(g.gate_id);
					return {
						...g,
						tolerance: Number(h?.tolerance ?? 0),
						baseline: num(h?.baseline ?? null),
						main: num(h?.main ?? null)
					};
				})
			};
		}
	})
];
