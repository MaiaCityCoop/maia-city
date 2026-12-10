// I-94: a gate version is measured only where its code is. A version arrives with a merge on
// main; a commit that lacks that merge (an older branch, next or live behind main) is measured
// with the version before, or not at all when the gate is new. What a commit holds is asked of
// GitHub, never of the run.
import type { CiClaims } from '../ci';
import { getForge } from '../forge';
import { IS_DELIVERED } from '../intent-lifecycle';
import type { OpContext } from './registry';
import { log } from '../log';

type Planned = { gate_id: string; def_hash: string };
type Change = {
	gate_id: string;
	def_hash: string | null;
	prev_def_hash: string | null;
	prev_state: string;
	anchor: string | null;
};
type Lacks = (sha: string | null) => boolean;

/** True for a merge that is on main's recent history and not in the commit's. */
async function lacking(ci: CiClaims): Promise<Lacks | null> {
	const history = getForge()?.history;
	if (!history) return null;
	try {
		const [main, mine] = await Promise.all([history('main', 1), history(ci.sha, 3)]);
		const held = new Set(mine);
		const recent = new Set(main);
		return (sha) => sha !== null && recent.has(sha) && !held.has(sha);
	} catch (e) {
		log('warn', 'gate.plan.history_unread', { error: e });
		return null;
	}
}

/** The version the commit's code goes with; null when the gate is not there yet. */
function versionFor(active: string, changes: Change[], lacks: Lacks): string | null {
	let version = active;
	for (const c of changes) {
		if (c.def_hash !== version) continue;
		if (!lacks(c.anchor)) break;
		if (c.prev_state !== 'active' || !c.prev_def_hash) return null;
		version = c.prev_def_hash;
	}
	return version;
}

/** Gates no intent in this commit asks for yet: referenced, and every delivered requirer lacks. */
async function notYetAsked(ctx: OpContext, own: string | null, lacks: Lacks) {
	const rows = await ctx.db.query<{ gate_id: string; intent: string; merge_sha: string | null }>(
		`SELECT g.id AS gate_id, i.id AS intent, i.merge_sha FROM gate g
		 JOIN ref r ON r.to_id = g.id AND r.rel = 'requires' JOIN intent i ON i.id = r.from_id
		 WHERE g.scope <> 'global'
		   AND (${IS_DELIVERED('i.state')} OR i.id = $1)`,
		[own]
	);
	const asked = new Set(
		rows.filter((r) => r.intent === own || !lacks(r.merge_sha)).map((r) => r.gate_id)
	);
	return new Set(rows.map((r) => r.gate_id).filter((id) => !asked.has(id)));
}

export async function heldByCommit<T extends Planned>(
	ctx: OpContext,
	ci: CiClaims,
	planned: T[],
	own: string | null
): Promise<T[]> {
	const lacks = await lacking(ci);
	if (!lacks) return planned;
	const changes = await ctx.db.query<Change>(
		`SELECT c.gate_id, c.def_hash, c.prev_def_hash, c.prev_state,
		        coalesce(c.applied_sha, i.merge_sha) AS anchor
		 FROM gate_change c JOIN intent i ON i.id = c.intent_id
		 WHERE c.applied_at IS NOT NULL ORDER BY c.applied_at DESC`
	);
	const early = await notYetAsked(ctx, own, lacks);
	const kept: { g: T; version: string | null }[] = [];
	for (const g of planned) {
		if (early.has(g.gate_id)) continue;
		const mine = changes.filter((c) => c.gate_id === g.gate_id);
		const version = versionFor(g.def_hash, mine, lacks);
		if (version === g.def_hash) kept.push({ g, version: null });
		else if (version) kept.push({ g, version });
	}
	// I-244: the older versions the commit asks for, read in one statement.
	const older = kept.filter((k) => k.version);
	const defs = older.length
		? await ctx.db.query<{ gate_id: string; def_hash: string }>(
				`SELECT d.gate_id, d.def_hash, d.runner, d.spec, d.rule, d.source_hash FROM gate_def d
				 JOIN unnest($1::uuid[], $2::text[]) AS u(gate_id, def_hash)
				   ON d.gate_id = u.gate_id AND d.def_hash = u.def_hash`,
				[older.map((k) => k.g.gate_id), older.map((k) => k.version)]
			)
		: [];
	const byKey = new Map(defs.map(({ gate_id, ...def }) => [`${gate_id}:${def.def_hash}`, def]));
	return kept.map(({ g, version }) =>
		version ? { ...g, ...byKey.get(`${g.gate_id}:${version}`) } : g
	);
}
