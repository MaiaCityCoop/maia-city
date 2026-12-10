// The judge's reuse path (I-66, I-95, I-239): a planned gate whose verdict is already known for
// the same tree, or for the same inputs, is judged again for this run instead of measured.
import type { CiClaims } from '../ci';
import { getForge } from '../forge';
import { judgeValue } from '../gates';
import { judgeReport } from '../judge';
import { judgeSealed } from '../judge-seal';
import type { OpContext } from './registry';
import { EARLIER, type Earlier, sameInputs } from './verdict-inputs';

type Planned = { gate_id: string; name: string; def_hash: string };

/** Commits with the same tree as the run's: itself (other refs), its parents (a promotion's merge) and the PR's last judged commit. */
async function sameTree(ctx: OpContext, ci: CiClaims): Promise<string[]> {
	const forge = getForge();
	if (!forge?.commit) return [];
	// An unreadable commit has no known twin: it is measured on its own.
	const me = await forge.commit(ci.sha).catch(() => null);
	if (!me) return [];
	const [last] =
		ci.pr != null
			? await ctx.db.query<{ commit_sha: string }>(
					`SELECT commit_sha FROM verdict WHERE pr_number = $1 AND commit_sha <> $2
					 ORDER BY at DESC, xmin::text::bigint DESC LIMIT 1`,
					[ci.pr, ci.sha]
				)
			: [];
	const others = [...new Set([...me.parents, ...(last ? [last.commit_sha] : [])])];
	// The commit itself counts too: the merge queue measured exactly what main now holds.
	const same: string[] = [ci.sha];
	for (const sha of others) {
		// An unreadable commit is simply not counted as the same tree.
		const c = await forge.commit(sha).catch(() => null);
		if (c?.tree === me.tree) same.push(sha);
	}
	return same;
}

/**
 * The newest verdict of each planned gate version on these commits (and refs, if given). I-322: a
 * newest row without the judge's seal counts as a failure: it is evidence of tampering, never a pass,
 * and no older row stands in for it.
 */
async function newest(ctx: OpContext, gates: Planned[], shas: string[], ref?: string) {
	const rows = await ctx.db.query<Earlier>(
		`SELECT DISTINCT ON (v.gate_id, v.def_hash) ${EARLIER} FROM verdict v
		 WHERE v.commit_sha = ANY($1::text[]) AND v.def_hash = ANY($2::text[]) AND ($3::text IS NULL OR v.ref = $3)
		 ORDER BY v.gate_id, v.def_hash, v.at DESC, v.xmin::text::bigint DESC`,
		[shas, gates.map((g) => g.def_hash), ref ?? null]
	);
	return new Map(
		rows.map((v) => [`${v.gate_id} ${v.def_hash}`, { ...v, pass: v.pass && judgeSealed(v) }])
	);
}

/**
 * I-66: a tree is measured once. The judge alone decides, from verdicts it recorded itself: each
 * planned gate whose newest verdict on a commit with the same git tree (asked of GitHub, never of
 * the run), at its active version, still passes against today's baseline is judged again for this
 * run's commit and ref. I-95: per gate, so one new or changed gate, a failed or missing verdict or a
 * tighter baseline means measuring that gate only; `missing` names the gates left to measure.
 * I-239: a gate this commit and its tree never judged is also reused when a push run judged the
 * same version on the same inputs (sameInputs).
 */
export async function reuseVerdicts(ctx: OpContext, ci: CiClaims, gates: Planned[]) {
	const key = (g: { gate_id: string; def_hash: string }) => `${g.gate_id} ${g.def_hash}`;
	// Gates this run's own commit and ref already passed need nothing more.
	const own = await newest(ctx, gates, [ci.sha], ci.ref);
	const todo = gates.filter((g) => !own.get(key(g))?.pass);
	if (!todo.length) return { reused: true, from: [ci.sha], missing: [], verdicts: [] };
	const shas = await sameTree(ctx, ci);
	const earlier = shas.length ? await newest(ctx, todo, shas) : new Map<string, Earlier>();
	// A failure on this commit or its tree is evidence: only gates neither judged look at inputs.
	const unjudged = todo.filter((g) => !own.has(key(g)) && !earlier.has(key(g)));
	const unchanged = await sameInputs(ctx, ci, unjudged);
	const candidate = (g: Planned) => earlier.get(key(g)) ?? unchanged.get(key(g));
	const rules = await ctx.db.query<{
		id: string;
		rule: string;
		baseline: number | null;
		tolerance: number;
	}>(
		`SELECT g.id, g.rule, d.tolerance,
		        (SELECT b.value FROM baseline b WHERE b.gate_id = g.id ORDER BY b.at DESC LIMIT 1) AS baseline
		 FROM gate g JOIN gate_def d ON d.gate_id = g.id AND d.def_hash = g.def_hash WHERE g.id = ANY($1::uuid[])`,
		[todo.map((g) => g.gate_id)]
	);
	const ruleOf = new Map(rules.map((r) => [r.id, r]));
	const stillPasses = (g: Planned) => {
		const v = candidate(g);
		const r = ruleOf.get(g.gate_id);
		if (!v || !v.pass || !r) return false;
		const base = r.baseline == null ? null : Number(r.baseline);
		return judgeValue(r.rule, Number(v.value), base, Number(r.tolerance ?? 0)).pass;
	};
	const verdicts = [];
	const from = new Set<string>();
	for (const g of todo.filter(stillPasses)) {
		const v = candidate(g)!;
		from.add(v.commit_sha);
		const why = earlier.has(key(g)) ? 'the same tree (I-66)' : 'the same inputs (I-239)';
		const log = `Reused: verdict ${v.id} on ${v.commit_sha}, ${why}.`;
		const kept = v.input_hash ? { inputs: { hash: v.input_hash } } : {};
		verdicts.push({
			gate_id: g.gate_id,
			...(await judgeReport(ctx, ci, {
				...g,
				value: Number(v.value),
				log,
				reusedFrom: v.id,
				...kept
			}))
		});
	}
	const missing = todo.filter((g) => !stillPasses(g)).map((g) => g.name);
	return { reused: !missing.length, from: [...from], missing, verdicts };
}
