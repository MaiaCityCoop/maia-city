// I-239: a verdict is derived data of (def_hash, input hash). What the judge keeps of a run's
// inputs, and which earlier verdict a run may reuse because its inputs are unchanged. The judge
// (api/judge.ts) alone calls these; the hashing itself is pure (api/gates).
// I-322: one shared store. Every run measured by main's runner in the sandbox (I-306) is kept under
// its input hash, a PR's too; only push runs' manifests say which files a verdict depends on.
import type { CiClaims } from '../ci';
import { getForge } from '../forge';
import { indexTree, inputHash, type TreeIndex } from '../gates';
import { judgeSealed } from '../judge-seal';
import { log } from '../log';
import type { OpContext } from './registry';

type Planned = { gate_id: string; def_hash: string };
/** An earlier verdict a run may re-judge, with what its seal covers (I-322). */
export type Earlier = {
	id: string;
	gate_id: string;
	def_hash: string;
	value: number;
	pass: boolean;
	commit_sha: string;
	ref: string | null;
	pr_number: number | null;
	input_hash: string | null;
	judge: string;
	seal: string | null;
};
/** The verdict columns an Earlier reads, for a query on `verdict` aliased as v. */
export const EARLIER =
	'v.id, v.gate_id, v.def_hash, v.value, v.pass, v.commit_sha, v.ref, v.pr_number, v.input_hash, v.judge, v.seal';
/**
 * I-302: Skills whose gates are never reused on their inputs: they run on every PR in full, and only
 * an identical git tree (I-66) stands in for their run. Security gates cost little and guard the most.
 */
export const NEVER_ON_INPUTS = ['Security'];

/** The refs whose runs record inputs: main's runner on merged code. */
const PUSHED = ['refs/heads/main', 'refs/heads/next', 'refs/heads/live'];

/**
 * I-239: runs whose manifests say which files a verdict depends on: main's runner measuring merged
 * code. I-322: their verdicts are also the only ones main, next and live reuse (G-346).
 */
export function recordsInputs(ci: CiClaims) {
	return ci.event === 'push' && /^refs\/heads\/(main|next|live)$/.test(ci.ref);
}

/** Each commit's git tree, asked of GitHub once per commit and instance. */
const trees = new Map<string, Promise<TreeIndex | null>>();
export function treeOf(sha: string): Promise<TreeIndex | null> {
	const tree = getForge()?.tree;
	if (!tree) return Promise.resolve(null);
	if (!trees.has(sha)) {
		if (trees.size >= 20) trees.delete(trees.keys().next().value!);
		// An unreadable tree knows no inputs: every gate is measured, as before I-239, and the
		// next run asks GitHub again.
		const read = tree(sha).then(indexTree, (e: unknown) => {
			trees.delete(sha);
			log('warn', 'judge.tree_unread', { sha, error: e });
			return null;
		});
		trees.set(sha, read);
	}
	return trees.get(sha)!;
}

/**
 * I-239: the input hash this verdict is kept under, hashed from the commit's git tree (never from
 * the run); null when none is known. Only a push run's manifest is stored (once per hash): it is
 * the closure later runs hash their own tree with. I-322: a PR's or the merge queue's run keeps the
 * hash alone, so its verdict is found only where a trusted closure gives exactly that hash.
 */
export async function keptInputs(
	ctx: OpContext,
	ci: CiClaims,
	r: { gate_id: string; def_hash: string; inputs?: { files: string[] } | { hash: string } }
) {
	if (!r.inputs) return null;
	if ('hash' in r.inputs) return r.inputs.hash;
	const tree = await treeOf(ci.sha);
	const hash = tree && inputHash(r.inputs.files, tree);
	if (!hash || !recordsInputs(ci)) return hash || null;
	await ctx.db.query(
		`INSERT INTO verdict_input (gate_id, def_hash, input_hash, files) VALUES ($1, $2, $3, $4)
		 ON CONFLICT DO NOTHING`,
		[r.gate_id, r.def_hash, hash, JSON.stringify([...new Set(r.inputs.files)].sort())]
	);
	return hash;
}

/**
 * I-239: for gates this commit and its tree never judged, the newest verdict recorded for the same
 * version under the input hash this commit's git tree gives one of that version's manifests (the
 * newest two behind a passing push verdict), where it passed. Only push runs on main, next or live
 * record manifests, and the judge hashes them from GitHub, so nothing a PR's code ran or claimed
 * decides which files count. I-302: a gate in NEVER_ON_INPUTS is never among them.
 * I-322: a PR (or the merge queue) finds that verdict on any ref, another PR's included: a match
 * means that run read exactly the closure's files with exactly these bytes. A push run on main,
 * next or live stands only on push runs' verdicts (G-346). The newest verdict decides, and only
 * when it carries the judge's seal.
 */
export async function sameInputs(ctx: OpContext, ci: CiClaims, all: Planned[]) {
	const found = new Map<string, Earlier>();
	if (!all.length) return found;
	const guarded = await ctx.db.query<{ id: string }>(
		`SELECT g.id FROM gate g JOIN skill s ON s.id = g.skill_id
		 WHERE g.id = ANY($1::uuid[]) AND s.name = ANY($2::text[])`,
		[all.map((g) => g.gate_id), NEVER_ON_INPUTS]
	);
	const never = new Set(guarded.map((r) => r.id));
	const gates = all.filter((g) => !never.has(g.gate_id));
	if (!gates.length) return found;
	const manifests = await ctx.db.query<{ gate_id: string; def_hash: string; files: string[] }>(
		`SELECT gate_id, def_hash, files FROM (
		   SELECT i.gate_id, i.def_hash, i.files,
		          row_number() OVER (PARTITION BY i.gate_id, i.def_hash ORDER BY i.at DESC) AS n
		   FROM verdict_input i JOIN unnest($1::uuid[], $2::text[]) AS u(gate_id, def_hash)
		     ON i.gate_id = u.gate_id AND i.def_hash = u.def_hash
		   WHERE EXISTS (SELECT 1 FROM verdict v WHERE v.gate_id = i.gate_id AND v.def_hash = i.def_hash
		                   AND v.input_hash = i.input_hash AND v.pass AND v.ref = ANY($3::text[]))
		 ) m WHERE n <= 2`,
		[gates.map((g) => g.gate_id), gates.map((g) => g.def_hash), PUSHED]
	);
	const tree = manifests.length ? await treeOf(ci.sha) : null;
	if (!tree) return found;
	const asked = manifests.flatMap((m) => {
		const hash = inputHash(m.files, tree);
		return hash ? [{ ...m, hash }] : [];
	});
	if (!asked.length) return found;
	const rows = await ctx.db.query<Earlier>(
		`SELECT DISTINCT ON (v.gate_id, v.def_hash) ${EARLIER}
		 FROM verdict v JOIN unnest($1::uuid[], $2::text[], $3::text[]) AS u(gate_id, def_hash, input_hash)
		   ON v.gate_id = u.gate_id AND v.def_hash = u.def_hash AND v.input_hash = u.input_hash
		 WHERE $4::text[] IS NULL OR v.ref = ANY($4::text[])
		 ORDER BY v.gate_id, v.def_hash, v.at DESC, v.xmin::text::bigint DESC`,
		[
			asked.map((m) => m.gate_id),
			asked.map((m) => m.def_hash),
			asked.map((m) => m.hash),
			ci.event === 'push' ? PUSHED : null
		]
	);
	for (const v of rows) if (v.pass && judgeSealed(v)) found.set(`${v.gate_id} ${v.def_hash}`, v);
	return found;
}
