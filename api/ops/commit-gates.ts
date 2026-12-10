// I-408 (a slice of I-402): the gate set of a commit on main, next or live is the gate files that
// commit carries, by hash. For each planned gate whose file the commit's tree holds (read from
// GitHub by the judge, never from the run), the version planned is the one whose stored source is
// that file. The active pointer decides only where the commit carries no file of the gate (a source
// kept only on live, a gate not merged yet) or no version matches it: never fewer gates (G-346).
// A PR is not planned here: its versions stay locked by live (active and proposed, I-14).
import type { CiClaims } from '../ci';
import { gitBlobId } from '../gates';
import { log } from '../log';
import { RUNNABLE } from './open-work';
import type { OpContext } from './registry';
import { recordsInputs, treeOf } from './verdict-inputs';

type Planned = { gate_id: string; def_hash: string };
type Version = {
	gate_id: string;
	def_hash: string;
	runner: string;
	spec: { path?: string };
	rule: string;
	source_hash: string;
	source_oid: string | null;
};

/** Each version's git object id, computed once from its stored source and kept on the version. */
async function withOids(ctx: OpContext, versions: Version[]) {
	const missing = [...new Set(versions.filter((v) => !v.source_oid).map((v) => v.source_hash))];
	const oids = new Map<string, string>();
	for (const hash of missing) {
		const bytes = await ctx.files.get(`blobs/${hash}`);
		if (bytes) oids.set(hash, gitBlobId(new Uint8Array(bytes)));
	}
	if (oids.size)
		await ctx.db.query(
			`UPDATE gate_def d SET source_oid = u.oid FROM unnest($1::text[], $2::text[]) AS u(hash, oid)
			 WHERE d.source_hash = u.hash AND d.source_oid IS NULL`,
			[[...oids.keys()], [...oids.values()]]
		);
	return versions.map((v) => ({
		...v,
		source_oid: v.source_oid ?? oids.get(v.source_hash) ?? null
	}));
}

/**
 * The plan of a push on main, next or live: each planned gate at the version its commit carries.
 * `active` is every gate the run measures at its active version, `held` today's plan for the
 * commit (api/ops/in-commit.ts), which stands where the commit carries no version of a gate.
 */
export async function gatesCarried<T extends Planned>(
	ctx: OpContext,
	ci: CiClaims,
	active: T[],
	held: T[]
): Promise<T[]> {
	if (!recordsInputs(ci) || !active.length) return held;
	const tree = await treeOf(ctx, ci.sha);
	if (!tree) return held;
	const rows = await ctx.db.query<Version>(
		`SELECT gate_id, def_hash, runner, spec, rule, source_hash, source_oid FROM gate_def
		 WHERE gate_id = ANY($1::uuid[]) AND runner = ANY($2::text[]) ORDER BY created_at DESC`,
		[active.map((g) => g.gate_id), RUNNABLE]
	);
	const fileAt = (path: unknown) => {
		const node = typeof path === 'string' ? tree.nodes.get(path) : undefined;
		return node?.kind === 'file' ? node.sha : null;
	};
	const versions = await withOids(
		ctx,
		rows.filter((v) => fileAt(v.spec.path))
	);
	const heldBy = new Map(held.map((g) => [g.gate_id, g]));
	const plan: T[] = [];
	for (const g of active) {
		// Newest first; the active version, then today's plan, win a tie (same file, another rule).
		const carried = versions.filter(
			(v) => v.gate_id === g.gate_id && v.source_oid === fileAt(v.spec.path)
		);
		const kept = heldBy.get(g.gate_id);
		const pick =
			carried.find((v) => v.def_hash === g.def_hash) ??
			carried.find((v) => v.def_hash === kept?.def_hash) ??
			carried[0];
		if (pick) {
			const { source_oid: _, ...def } = pick;
			plan.push({ ...g, ...def });
			continue;
		}
		if (versions.some((v) => v.gate_id === g.gate_id))
			log('warn', 'gate.plan.uncarried', { gate: g.gate_id, sha: ci.sha });
		if (kept) plan.push(kept);
	}
	return plan;
}
