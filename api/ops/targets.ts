// I-309: the throughput targets, measured. The goal is 5x merges a day on the same runners while
// the gates get harder; each target is read from what harness.metrics already measured (one copy of
// every number) and held to its rule by the gates' own compare. A target nothing measures yet is
// null, never met by default.
import { compare, parseRule } from '../gates';
import type { OpContext } from './registry';
import { ratio, type Ceiling } from './throughput';

/** I-309's targets, in the goal's order: speed first, then cost per merge, then quality. */
export const TARGETS = [
	['merged_per_day', '>= 750'],
	['actions_at_once', '<= 20'],
	['runner_queue_seconds', '< 30'],
	['ci_minutes_per_merge', '<= 5'],
	['gate_verdicts_per_merge', '<= 60'],
	['fix_rounds_per_merge', '<= 0.15'],
	['first_judge_green', '>= 0.85'],
	['revert_rate', '<= 0.03'],
	['unmeasured_on_main', '== 0']
] as const;
type Name = (typeof TARGETS)[number][0];

export type Target = {
	name: Name;
	value: number | null;
	rule: string;
	met: boolean | null;
	source: string;
};

/** First judge runs green: of the PRs first judged in the window, those whose first commit passed every verdict. */
export async function firstJudgeGreen(ctx: OpContext, window: string[]) {
	const rows = await ctx.db.query<{ prs: number; green: number }>(
		`WITH c AS (
		   SELECT pr_number, commit_sha, min(at) AS first, bool_and(pass) AS pass
		   FROM verdict WHERE pr_number IS NOT NULL GROUP BY pr_number, commit_sha),
		 f AS (SELECT DISTINCT ON (pr_number) pr_number, first, pass FROM c ORDER BY pr_number, first)
		 SELECT count(*)::int AS prs, count(*) FILTER (WHERE pass)::int AS green
		 FROM f WHERE first >= $1 AND first < $2`,
		window
	);
	return rows[0]!;
}

type Measured = {
	flow: { merged: number; merged_per_day: number };
	cost_per_merge: {
		gate_verdicts: number | null;
		ci_minutes: number | null;
		fix_rounds: number | null;
	};
	runner_queue: { p80_seconds: number | null; source: string };
	ceilings: Ceiling[];
	quality: { revert_rate: number; unmeasured_on_main: string[] };
	first: { prs: number; green: number };
};

/** Each target with its value from harness.metrics' own numbers, its rule and whether it is met. */
export function targetsOf(m: Measured): Target[] {
	const merges = m.flow.merged > 0;
	const actions = m.ceilings.find((c) => c.name === 'actions_at_once');
	const values: Record<Name, [number | null, string]> = {
		merged_per_day: [m.flow.merged_per_day, 'flow: merges in the window per day'],
		actions_at_once: [actions?.used ?? null, `ceilings: ${actions?.source ?? 'none'}`],
		runner_queue_seconds: [
			m.runner_queue.p80_seconds,
			`runner_queue p80: ${m.runner_queue.source}`
		],
		ci_minutes_per_merge: [merges ? m.cost_per_merge.ci_minutes : null, 'cost_per_merge'],
		gate_verdicts_per_merge: [merges ? m.cost_per_merge.gate_verdicts : null, 'cost_per_merge'],
		fix_rounds_per_merge: [merges ? m.cost_per_merge.fix_rounds : null, 'cost_per_merge'],
		first_judge_green: [
			ratio(m.first.green, m.first.prs),
			'verdicts: PRs whose first judged commit passed every gate, of those first judged in the window'
		],
		revert_rate: [m.quality.revert_rate, 'quality'],
		unmeasured_on_main: [m.quality.unmeasured_on_main.length, 'quality: gates unmeasured on main']
	};
	return TARGETS.map(([name, rule]) => {
		const [value, source] = values[name];
		const r = parseRule(rule);
		return {
			name,
			value,
			rule,
			met: value === null ? null : compare(value, r.op, r.target),
			source
		};
	});
}
