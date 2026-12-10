// I-272: what a person reviews before signing, read from live's own records: per intent its First
// principles, the areas its merge touched and whether the change is quiet. The one place these
// rules live; the release ops only call them.
import { getForge } from '../forge';
import { isLooser } from '../gates';
import { log } from '../log';
import type { OpContext } from './registry';

/** The areas a signer must look at, each with the paths that mean it. */
const AREAS: [string, RegExp][] = [
	['access', /^api\/(access\/|auth\.ts$|identity\.ts$)/],
	['secrets and services', /^(api\/(config\.ts$|services\/|adapters\/)|\.env)/],
	['billing', /^api\/(billing\/|ops\/billing)/],
	['database migrations', /^db\/migrations\//],
	['workflows and deploy', /^(\.github\/workflows\/|neon\.ts$)/],
	['maia mod and worker', /^(mods\/|cloud\/worker\.md$)/]
];

/** The risky areas these paths touch, in the order above. */
export function riskAreas(paths: string[]): string[] {
	return AREAS.filter(([, re]) => paths.some((p) => re.test(p))).map(([name]) => name);
}

const QUIET = /^(gates\/|test\/|e2e\/)|\.test\.ts$/;

/** A change to tests and gates only: little to review. No paths is not quiet, it is unknown. */
export function isQuiet(paths: string[]): boolean {
	return paths.length > 0 && paths.every((p) => QUIET.test(p));
}

/** The text of the goal's "## First principles" section, or null. */
export function principlesOf(goal: string): string | null {
	const m = /^## First principles[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(goal);
	const text = m?.[1]?.trim();
	return text ? text : null;
}

/** I-272: what each intent carries beyond the signed record, for the person reviewing it. */
const REVIEW_COLUMNS = `i.id, i.goal, i.merge_paths, i.merge_sha, i.created_at,
	(SELECT coalesce(json_agg(json_build_object('name', 'G-' || g.seq, 'rule', d.rule,
	        'tolerance', d.tolerance, 'prev_rule', p.rule, 'prev_tolerance', p.tolerance,
	        'security_changed', c.def_hash IS NOT NULL AND c.prev_state = 'active'
	          AND c.def_hash IS DISTINCT FROM c.prev_def_hash
	          AND EXISTS (SELECT 1 FROM skill s WHERE s.id = g.skill_id AND s.name = 'Security'))
	        ORDER BY g.seq), '[]')
	   FROM gate_change c JOIN gate g ON g.id = c.gate_id
	   LEFT JOIN gate_def d ON d.gate_id = c.gate_id AND d.def_hash = c.def_hash
	   LEFT JOIN gate_def p ON p.gate_id = c.gate_id AND p.def_hash = c.prev_def_hash
	  WHERE c.intent_id = i.id AND c.applied_at IS NOT NULL) AS rules,
	(SELECT count(*)::int FROM ref r JOIN trace t ON t.id = r.from_id
	  WHERE r.to_id = i.id AND r.rel = 'about' AND t.title LIKE 'Fix round%') AS fix_rounds,
	(SELECT count(*)::int FROM ref r JOIN trace t ON t.id = r.from_id
	  WHERE r.to_id = i.id AND r.rel = 'about' AND t.title LIKE 'Reverted%') AS reverts,
	(SELECT max(t.at) FROM ref r JOIN trace t ON t.id = r.from_id
	  WHERE r.to_id = i.id AND r.rel = 'about' AND t.kind = 'state' AND t.title LIKE '%-> proposal')
	  AS proposed_at`;

type Rules = {
	name: string;
	rule: string | null;
	tolerance: number | null;
	prev_rule: string | null;
	prev_tolerance: number | null;
	/** I-396: an active Security gate got a new definition (source, rule, spec or runner). */
	security_changed: boolean;
};
type ReviewRow = {
	id: string;
	goal: string;
	merge_paths: string[] | null;
	merge_sha: string | null;
	created_at: string;
	rules: Rules[];
	fix_rounds: number;
	reverts: number;
	proposed_at: string | null;
};
export type Shown = { id: string; gates: { name: string }[] };

/** A retirement, a looser rule or more slack loosens what the gate held. */
function loosens(r: Rules) {
	if (!r.prev_rule) return false;
	if (!r.rule) return true;
	return isLooser(r.rule, r.prev_rule) || Number(r.tolerance) > Number(r.prev_tolerance);
}

/** At most this many intents a review reads from the forge, so one view never fans out (G-150). */
const FORGE_READS = 10;

/**
 * I-291: the paths a merge touched, from the forge, for an intent whose runner did not report them
 * (a merge before I-272). Kept on the intent, so GitHub is asked once; null when it cannot be read,
 * and the card then leaves the areas out (the log says why).
 */
async function pathsFromForge(ctx: OpContext, r: ReviewRow): Promise<string[] | null> {
	const forge = getForge();
	if (!r.merge_sha || !forge?.commit || !forge.compare) return null;
	try {
		const [parent] = (await forge.commit(r.merge_sha)).parents;
		if (!parent) return null;
		const paths = (await forge.compare(parent, r.merge_sha)).map((f) => f.path);
		await ctx.db.query('UPDATE intent SET merge_paths = $2 WHERE id = $1 AND merge_paths IS NULL', [
			r.id,
			paths
		]);
		return paths;
	} catch (e) {
		log('warn', 'release.areas_unread', { intent: r.id, error: e });
		return null;
	}
}

/** Fills in the merge paths the runner did not report, for the first FORGE_READS such intents. */
async function withPaths(ctx: OpContext, rows: ReviewRow[]) {
	const missing = rows.filter((r) => !r.merge_paths && r.merge_sha).slice(0, FORGE_READS);
	for (const r of missing) r.merge_paths = await pathsFromForge(ctx, r);
	return rows;
}

/** I-272: each intent with its principles, gate rules, touched areas and numbers. */
export async function reviewed(ctx: OpContext, intents: Shown[]) {
	const rows = await withPaths(
		ctx,
		await ctx.db.query<ReviewRow>(
			`SELECT ${REVIEW_COLUMNS} FROM intent i WHERE i.id = ANY($1::uuid[])`,
			[intents.map((i) => i.id)]
		)
	);
	const by = new Map(rows.map((r) => [r.id, r]));
	return intents.map((i) => {
		const r = by.get(i.id);
		if (!r) return i;
		const rules = new Map(r.rules.map((x) => [x.name, x]));
		const paths = r.merge_paths;
		const proposed = r.proposed_at ? new Date(r.proposed_at).getTime() : Date.now();
		return {
			...i,
			principles: principlesOf(r.goal),
			gates: i.gates.map((g) => {
				const x = rules.get(g.name);
				return {
					...g,
					rule: x?.rule ?? null,
					prev_rule: x?.prev_rule ?? null,
					loosens: !!x && loosens(x),
					security_changed: !!x?.security_changed
				};
			}),
			areas: paths ? riskAreas(paths) : null,
			quiet: paths ? isQuiet(paths) : false,
			numbers: {
				fix_rounds: r.fix_rounds,
				reverts: r.reverts,
				idea_to_proposal_s: Math.max(
					0,
					Math.round((proposed - new Date(r.created_at).getTime()) / 1000)
				)
			}
		};
	});
}

/**
 * I-396: every Security gate whose definition changed in the release. Its rule may read the same
 * while its source no longer holds anything, so the signer reads the new source before signing.
 */
export function securityChanges(
	intents: { gates: { name: string; security_changed?: boolean }[] }[]
) {
	const names = intents.flatMap((i) =>
		i.gates.filter((g) => g.security_changed).map((g) => g.name)
	);
	return [...new Set(names)];
}
