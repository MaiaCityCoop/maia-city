// I-14: gate changes travel with an intent. Proposing records them; the plan of that PR (and of
// queued PRs ahead of it) measures them; the judge applies them at merge (api/judge.ts).
import type { CiClaims } from '../ci';
import { appendTrace } from './intents';
import type { OpContext } from './registry';

/** Records a proposed version (or, with def_hash null, a retirement) on the intent. */
export async function propose(
	ctx: OpContext,
	intent: string,
	gate: string,
	def_hash: string | null
) {
	const [w] = await ctx.db.query<{ txid: string }>(
		`INSERT INTO gate_change (intent_id, gate_id, def_hash, proposed_by) VALUES ($1, $2, $3, $4)
		 ON CONFLICT (intent_id, gate_id) DO UPDATE SET def_hash = excluded.def_hash,
		   proposed_by = excluded.proposed_by, at = now(), applied_at = NULL
		 RETURNING pg_current_xact_id()::text AS txid`,
		[intent, gate, def_hash, ctx.user.name]
	);
	const [g] = await ctx.db.query<{ name: string }>(
		`SELECT 'G-' || seq AS name FROM gate WHERE id = $1`,
		[gate]
	);
	await appendTrace(ctx, {
		about: [intent, gate],
		kind: 'note',
		title: `${g.name}: ${def_hash ? 'new version' : 'retirement'} proposed, takes effect at merge`
	});
	return w.txid;
}

/** Which intents' unapplied changes a run measures: its PR's, and in the queue those ahead. */
const MEASURED_BY = `i.pr_number = $1 OR ($2 AND i.queued_at IS NOT NULL)`;

export function proposedChanges(ctx: OpContext, ci: CiClaims) {
	return ctx.db.query<{ gate_id: string; def_hash: string | null }>(
		`SELECT c.gate_id, c.def_hash FROM gate_change c JOIN intent i ON i.id = c.intent_id
		 WHERE c.applied_at IS NULL AND (${MEASURED_BY}) ORDER BY c.at`,
		[ci.pr, ci.event === 'merge_group']
	);
}

/** The planned gates with the run's proposed changes laid over the active ones. */
export async function withChanges<T extends { gate_id: string }>(
	ctx: OpContext,
	ci: CiClaims,
	planned: T[],
	runnable: readonly string[]
): Promise<T[]> {
	if (ci.pr == null) return planned;
	const byGate = new Map(planned.map((g) => [g.gate_id, g]));
	// The last change to each gate wins, as the run proposed them in order.
	const last = new Map((await proposedChanges(ctx, ci)).map((c) => [c.gate_id, c.def_hash]));
	for (const gate of last.keys()) byGate.delete(gate);
	const proposed = [...last].flatMap(([gate_id, def_hash]) =>
		def_hash ? [{ gate_id, def_hash }] : []
	);
	// Every proposed version in one read (rule 9, I-181).
	const rows = await ctx.db.query<T>(
		`SELECT g.id AS gate_id, 'G-' || g.seq AS name, g.title, d.def_hash, d.runner, d.spec, d.rule, d.source_hash
		 FROM unnest($1::uuid[], $2::text[]) AS p(gate_id, def_hash)
		 JOIN gate g ON g.id = p.gate_id JOIN gate_def d ON d.gate_id = g.id AND d.def_hash = p.def_hash
		 WHERE d.runner = ANY($3::text[])`,
		[proposed.map((c) => c.gate_id), proposed.map((c) => c.def_hash), runnable]
	);
	for (const row of rows) byGate.set(row.gate_id, row);
	return [...byGate.values()];
}
