// I-268: what a session reads to judge its PR's gates before it pushes (bun run gates:changed).
// The plan is gate.plan's own rule (plannedGates, then the intent's proposed versions laid over
// the active ones); a person asks it by intent, since only CI holds the token gate.plan needs.
// I-300: the answer is one short row per gate (about 290 gates in well under 32 KB), and the
// planned sources of the gates a session names, so its check measures what the PR will run.
import * as z from 'zod';
import { sourceOf } from './ci';
import { changesOf, overlay } from './gate-changes';
import { plannedGates, RUNNABLE } from './gates';
import { intentId, intentKey } from './intents';
import { defineOp, OpError, type OpContext } from './registry';

/** The row's columns; scripts/gates-changed.ts reads rows by these names. */
export const PREVIEW_COLUMNS = [
	'name',
	'runner',
	'path',
	'test',
	'rule',
	'tolerance',
	'baseline',
	'main',
	'def',
	'source'
] as const;

/** A hash prefix long enough to tell versions apart, short enough to keep the rows small. */
const SHORT = 12;

type Planned = {
	gate_id: string;
	name: string;
	def_hash: string;
	runner: string;
	spec: { path: string; name?: string };
	rule: string;
	source_hash: string;
};

/** The gates the intent's PR will measure, each at the version it will run. */
async function planOf(ctx: OpContext, id: string) {
	const active = (await plannedGates(ctx, id)) as Planned[];
	return overlay(ctx, active, await changesOf(ctx, id), RUNNABLE);
}

/** I-300: the planned sources of the named gates, as the judge stores them. */
async function sourcesOf(ctx: OpContext, gates: Planned[], names: string[]) {
	const byName = new Map(gates.map((g) => [g.name.toUpperCase(), g]));
	const out: Record<string, { path: string; base64: string }> = {};
	for (const name of names) {
		const g = byName.get(name.toUpperCase());
		if (!g) throw new OpError(400, `not_planned: ${name}`);
		out[g.name] = { path: g.spec.path, base64: await sourceOf(ctx, g.source_hash) };
	}
	return out;
}

export const previewOps = [
	defineOp({
		name: 'gate.preview',
		kind: 'query',
		description:
			"I-268: the gates the intent's PR will measure (as gate.plan plans them: active global gates, delivered intents' gates and its own, with its proposed versions laid over the active ones), each with what the judge holds it to. I-300: one row per gate, in `columns` order: name, runner, path, test (the spec's test name or null), rule, tolerance, baseline (null when none), main (main's last value at that version), def and source (12-hex prefixes of the version and source hashes). With `sources` (gate names) it answers only those gates' planned sources ({ path, base64 }) instead. Save the answers as JSON and run `bun run gates:changed <files>` to measure and judge them locally before pushing.",
		input: z.object({
			intent: intentKey,
			sources: z
				.array(z.string().regex(/^G-\d+$/i))
				.min(1)
				.max(300)
				.optional()
		}),
		run: async (ctx, input) => {
			const id = await intentId(ctx, input.intent);
			const [{ seq }] = await ctx.db.query<{ seq: string }>(
				'SELECT seq FROM intent WHERE id = $1',
				[id]
			);
			const gates = await planOf(ctx, id);
			if (input.sources)
				return { intent: `I-${seq}`, sources: await sourcesOf(ctx, gates, input.sources) };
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
			const num = (v: number | string | null | undefined) => (v == null ? null : Number(v));
			const byId = new Map(held.map((h) => [h.gate_id, h]));
			return {
				intent: `I-${seq}`,
				columns: PREVIEW_COLUMNS,
				gates: gates.map((g) => {
					const h = byId.get(g.gate_id);
					return [
						g.name,
						g.runner,
						g.spec.path,
						g.spec.name ?? null,
						g.rule,
						Number(h?.tolerance ?? 0),
						num(h?.baseline),
						num(h?.main),
						g.def_hash.slice(0, SHORT),
						g.source_hash.slice(0, SHORT)
					];
				})
			};
		}
	})
];
