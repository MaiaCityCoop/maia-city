// I-239: a verdict is derived data of (def_hash, input hash). What the judge keeps of a run's
// inputs, and which earlier verdict a run may reuse because its inputs are unchanged. The judge
// (api/judge.ts) alone calls these; the hashing itself is pure (api/gates).
import type { CiClaims } from '../ci';
import { getForge } from '../forge';
import { indexTree, inputHash, type TreeIndex } from '../gates';
import { log } from '../log';
import type { OpContext } from './registry';

type Planned = { gate_id: string; def_hash: string };
/** An earlier verdict a run may re-judge. */
export type Earlier = {
	id: string;
	gate_id: string;
	def_hash: string;
	value: number;
	commit_sha: string;
	input_hash: string | null;
};
/**
 * I-302: Skills whose gates are never reused on their inputs: they run on every PR in full, and only
 * an identical git tree (I-66) stands in for their run. Security gates cost little and guard the most.
 */
export const NEVER_ON_INPUTS = ['Security'];

/** The refs whose runs record inputs: main's runner on merged code. */
const PUSHED = ['refs/heads/main', 'refs/heads/next', 'refs/heads/live'];

/** I-239: runs whose recorded inputs another run may reuse: main's runner measuring merged code. */
export function recordsInputs(ci: CiClaims) {
	return ci.event === 'push' && /^refs\/heads\/(main|next|live)$/.test(ci.ref);
}

/** Each commit's git tree, asked of GitHub once per commit and instance. */
const trees = new Map<string, Promise<TreeIndex | null>>();
function treeOf(sha: string): Promise<TreeIndex | null> {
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
 * the run), its manifest stored once per hash; null when none is known.
 */
export async function keptInputs(
	ctx: OpContext,
	ci: CiClaims,
	r: { gate_id: string; def_hash: string; inputs?: { files: string[] } | { hash: string } }
) {
	if (!r.inputs || !recordsInputs(ci)) return null;
	if ('hash' in r.inputs) return r.inputs.hash;
	const tree = await treeOf(ci.sha);
	const hash = tree && inputHash(r.inputs.files, tree);
	if (!hash) return null;
	await ctx.db.query(
		`INSERT INTO verdict_input (gate_id, def_hash, input_hash, files) VALUES ($1, $2, $3, $4)
		 ON CONFLICT DO NOTHING`,
		[r.gate_id, r.def_hash, hash, JSON.stringify([...new Set(r.inputs.files)].sort())]
	);
	return hash;
}

/**
 * I-239: for gates this commit and its tree never judged, the newest verdict a push run on main,
 * next or live recorded for the same version under the input hash this commit's git tree gives one
 * of that version's manifests (the newest two behind a passing verdict), where it passed. Only
 * main's runner records manifests, and the judge hashes them from GitHub, so nothing a PR's code
 * ran or claimed decides a reuse. I-302: a gate in NEVER_ON_INPUTS is never among them.
 */
export async function sameInputs(ctx: OpContext, ci: CiClaims, all: Planned[]) {
	const found = new Map<string, Earlier & { pass: boolean }>();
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
	const rows = await ctx.db.query<Earlier & { pass: boolean }>(
		`SELECT DISTINCT ON (v.gate_id, v.def_hash) v.id, v.gate_id, v.def_hash, v.value, v.pass, v.commit_sha, v.input_hash
		 FROM verdict v JOIN unnest($1::uuid[], $2::text[], $3::text[]) AS u(gate_id, def_hash, input_hash)
		   ON v.gate_id = u.gate_id AND v.def_hash = u.def_hash AND v.input_hash = u.input_hash
		 WHERE v.ref = ANY($4::text[])
		 ORDER BY v.gate_id, v.def_hash, v.at DESC, v.xmin::text::bigint DESC`,
		[asked.map((m) => m.gate_id), asked.map((m) => m.def_hash), asked.map((m) => m.hash), PUSHED]
	);
	for (const v of rows) if (v.pass) found.set(`${v.gate_id} ${v.def_hash}`, v);
	return found;
}
