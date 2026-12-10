// The judge (I-1): the only code that writes verdicts and baselines. CI reports a
// measurement; the judge checks it against the active gate version and decides.
import type { CiClaims } from './ci';
import { improves, judgeChange, sealOf } from './gates';
import { judgeKey } from './judge-seal';
import { keptInputs } from './ops/verdict-inputs';
import { proposedChanges } from './ops/gate-changes';
import { appendTrace, storeBlob } from './ops/intents';
import { OpError, type OpContext } from './ops/registry';

/** Names the judge that wrote a verdict; bump when the judging logic changes. */
export const JUDGE = 'judge-v3';
/** I-67: a duration gate is judged by the median of this many latest times. */
export const WINDOW = 5;
const MAX_LOG = 1024 * 1024;

export type Report = {
	gate_id: string;
	def_hash: string;
	value: number;
	ms?: number;
	log?: string;
	/** I-66: the earlier verdict this one re-judges (same tree, same gate version). */
	reusedFrom?: string;
	/**
	 * I-239: what the run read (its manifest, scripts/gate-inputs.ts); kept only from a push run on
	 * main, next or live. A reused verdict instead carries the input hash the judge already knows.
	 */
	inputs?: { files: string[] } | { hash: string };
	/** I-380, I-397: main's runner measured it in the sandbox (I-306). */
	sandboxed?: boolean;
};

/** The median: the middle value, or the mean of the two middle ones. */
export function median(values: number[]) {
	const v = [...values].sort((a, b) => a - b);
	const mid = v.length >> 1;
	return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

/** The latest accepted times of a gate before this one, newest first: WINDOW - 1 of them. */
async function recentValues(ctx: OpContext, gateId: string) {
	const rows = await ctx.db.query<{ value: number }>(
		`SELECT value FROM measurement WHERE gate_id = $1 AND status = 'accepted' AND value IS NOT NULL
		 ORDER BY seq DESC LIMIT $2`,
		[gateId, WINDOW - 1]
	);
	return rows.map((x) => Number(x.value));
}

/** Whether the judge handed this version to this run (run_plan, I-76). */
async function inRunPlan(ctx: OpContext, ci: CiClaims, gate: string, def_hash: string) {
	const [row] = await ctx.db.query(
		`SELECT 1 FROM run_plan p, jsonb_array_elements(p.plan->'gates') g
		 WHERE p.run_id = $1 AND p.commit_sha = $2 AND p.ref = $3
		   AND g->>'gate_id' = $4 AND g->>'def_hash' = $5`,
		[ci.runId, ci.sha, ci.ref, gate, def_hash]
	);
	return !!row;
}

/**
 * I-240: main's value for this gate version at the run's merge base (pinned in its plan), so a PR
 * is judged by its own change; I-353: likewise a main push, at its first parent. Null on other
 * refs, or where main never judged that commit (on main: never judged it green).
 */
async function baseValue(ctx: OpContext, ci: CiClaims, gate: string, def_hash: string) {
	// I-353: a main push sits on its first parent; only a passing verdict there is a base, so a
	// violation main still holds stays red.
	const onMain = ci.event === 'push' && ci.ref === 'refs/heads/main';
	if (ci.event !== 'pull_request' && !onMain) return null;
	const [row] = await ctx.db.query<{ value: number }>(
		`SELECT v.value FROM run_plan p JOIN verdict v ON v.commit_sha = p.plan->>'base'
		 WHERE p.run_id = $1 AND p.commit_sha = $2 AND p.ref = $3
		   AND v.gate_id = $4 AND v.def_hash = $5 AND v.ref = 'refs/heads/main' AND (v.pass OR NOT $6)
		 ORDER BY v.at DESC, v.xmin::text::bigint DESC LIMIT 1`,
		[ci.runId, ci.sha, ci.ref, gate, def_hash, onMain]
	);
	return row ? Number(row.value) : null;
}

/**
 * Judges one report. I-397: `run` marks a report CI's runner sent (gate.report, gate.reports): it
 * is refused unless it ran in the sandbox. Reports the judge makes itself (reuse, stage times) are
 * not runs of a PR's code.
 */
export async function judgeReport(
	ctx: OpContext,
	ci: CiClaims,
	r: Report,
	{ run = false }: { run?: boolean } = {}
) {
	const [gate] = await ctx.db.query<{
		id: string;
		seq: string;
		title: string;
		state: string;
		def_hash: string | null;
		rule: string;
	}>('SELECT id, seq, title, state, def_hash, rule FROM gate WHERE id = $1', [r.gate_id]);

	const measure = async (
		status: 'accepted' | 'rejected',
		reason: string | null,
		logHash: string | null
	) => {
		const id = crypto.randomUUID();
		await ctx.db.query(
			`INSERT INTO measurement (id, gate_id, def_hash, commit_sha, ref, pr_number, value, ms, log_hash, run_id, status, reason)
			 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
			[
				id,
				r.gate_id,
				r.def_hash,
				ci.sha,
				ci.ref,
				ci.pr,
				Number.isFinite(r.value) ? r.value : null,
				r.ms ?? null,
				logHash,
				ci.runId,
				status,
				reason ?? (r.reusedFrom ? `reused ${r.reusedFrom}` : null)
			]
		);
		return id;
	};
	const reject = async (reason: string): Promise<never> => {
		if (gate) await measure('rejected', reason, null);
		throw new OpError(400, `rejected: ${reason}`);
	};

	if (!gate) throw new OpError(404, 'not_found');
	if (run && r.sandboxed !== true) return reject('unsandboxed');
	// I-14: this run may also be measuring a version its PR proposes.
	const proposed =
		ci.pr != null &&
		(await proposedChanges(ctx, ci)).some(
			(c) => c.gate_id === gate.id && c.def_hash === r.def_hash
		);
	// I-94: or the version pinned into its plan, which a merge may have replaced meanwhile, or
	// which is the one its commit's code goes with.
	const pinned = proposed || (await inRunPlan(ctx, ci, gate.id, r.def_hash));
	if (!pinned && gate.state !== 'active') return reject('inactive');
	if (!pinned && gate.def_hash !== r.def_hash) return reject('stale_def');
	const current = gate.def_hash === r.def_hash;
	if (!Number.isFinite(r.value)) return reject('bad_value');

	const [def] = await ctx.db.query<{ tolerance: number; rule: string; runner: string }>(
		'SELECT tolerance, rule, runner FROM gate_def WHERE gate_id = $1 AND def_hash = $2',
		[r.gate_id, r.def_hash]
	);
	if (pinned) gate.rule = def.rule;
	// I-67: a stage's time is noisy; its gate holds the median of the last WINDOW times.
	const duration = def?.runner === 'duration';
	const judged = duration ? median([r.value, ...(await recentValues(ctx, gate.id))]) : r.value;
	const [last] = await ctx.db.query<{ value: number }>(
		'SELECT value FROM baseline WHERE gate_id = $1 ORDER BY at DESC LIMIT 1',
		[gate.id]
	);
	const baseline = last ? Number(last.value) : null;
	// I-240, I-353: a PR or a main commit answers for its own change; a duration gate only on its stage.
	const base = duration ? null : await baseValue(ctx, ci, gate.id, r.def_hash);
	const { limit, pass } = judgeChange(
		gate.rule,
		judged,
		baseline,
		base,
		Number(def?.tolerance ?? 0)
	);

	// I-75: a log is kept only for a failing verdict, where someone reads why; a pass needs none.
	const logHash =
		r.log && !pass
			? await storeBlob(ctx, new TextEncoder().encode(r.log).slice(0, MAX_LOG), 'text/plain')
			: null;

	const measurementId = await measure('accepted', null, logHash);
	const verdictId = crypto.randomUUID();
	const inputHash = await keptInputs(ctx, ci, r);
	const key = judgeKey();
	const seal =
		key &&
		sealOf(key, {
			id: verdictId,
			gate_id: gate.id,
			def_hash: r.def_hash,
			commit_sha: ci.sha,
			ref: ci.ref,
			pr_number: ci.pr,
			value: judged,
			pass,
			input_hash: inputHash,
			judge: JUDGE
		});
	await ctx.db.query(
		`INSERT INTO verdict (id, gate_id, def_hash, commit_sha, value, pass, judge, measurement_id, limit_value, ref, pr_number, input_hash, seal)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
		[
			verdictId,
			gate.id,
			r.def_hash,
			ci.sha,
			judged,
			pass,
			JUDGE,
			measurementId,
			limit,
			ci.ref,
			ci.pr,
			inputHash,
			seal
		]
	);

	// The ratchet: only main moves it, only when the value passes and is strictly better. next
	// reports too (I-56) but never moves a baseline. A duration gate (I-67) is measured only on
	// its own stage's push, so that push moves it.
	let tightened = false;
	if (
		ci.event === 'push' &&
		(ci.ref === 'refs/heads/main' || duration) &&
		current &&
		pass &&
		improves(gate.rule, judged, baseline)
	) {
		await ctx.db.query(
			'INSERT INTO baseline (id, gate_id, value, commit_sha) VALUES ($1, $2, $3, $4)',
			[crypto.randomUUID(), gate.id, judged, ci.sha]
		);
		await ctx.db.query('UPDATE gate SET baseline = $2, updated_at = now() WHERE id = $1', [
			gate.id,
			judged
		]);
		tightened = true;
	}

	// A failing verdict on a PR lands in its intent's trace; the run's counts are one record at its
	// finish (I-275), so a 270-gate run is not 270 records.
	if (ci.pr != null && !pass) {
		const [intent] = await ctx.db.query<{ id: string }>(
			'SELECT id FROM intent WHERE pr_number = $1',
			[ci.pr]
		);
		if (intent)
			await appendTrace(ctx, {
				about: [intent.id],
				kind: 'measured',
				title: `G-${gate.seq} ${gate.title}: fail`.slice(0, 200),
				description: `${r.value} against ${gate.rule.split(' ')[0]} ${limit} on ${ci.sha.slice(0, 7)}`,
				summary: `Measured commit ${ci.sha}.`,
				outcome: 'fail',
				data: { gate: `G-${gate.seq}`, value: r.value, limit, sha: ci.sha, run: ci.runId }
			});
	}

	return {
		verdict: verdictId,
		gate: `G-${gate.seq}`,
		value: judged,
		limit,
		pass,
		baseline,
		tightened,
		commit: ci.sha
	};
}

/**
 * I-14: the PR merged, so what its intent proposed takes effect, by the judge alone. What was
 * there before is kept, so a red merge can be undone.
 */
export async function applyGateChanges(ctx: OpContext, pr: number) {
	const changes = await ctx.db.query<{
		intent_id: string;
		gate_id: string;
		def_hash: string | null;
		name: string;
		prev_def_hash: string | null;
		prev_state: string;
	}>(
		`SELECT c.intent_id, c.gate_id, c.def_hash, 'G-' || g.seq AS name,
		        g.def_hash AS prev_def_hash, g.state AS prev_state
		 FROM gate_change c JOIN intent i ON i.id = c.intent_id JOIN gate g ON g.id = c.gate_id
		 WHERE i.pr_number = $1 AND c.applied_at IS NULL ORDER BY g.seq`,
		[pr]
	);
	for (const c of changes)
		await setVersion(ctx, c.gate_id, c.def_hash, c.def_hash ? 'active' : 'retired');
	// I-244: every applied change is marked, with what it replaced, in one statement.
	if (changes.length)
		await ctx.db.query(
			`UPDATE gate_change c SET applied_at = now(), prev_def_hash = u.prev_def_hash,
			   prev_state = u.prev_state, applied_sha = $1
			 FROM jsonb_to_recordset($2::jsonb)
			   AS u(intent_id uuid, gate_id uuid, prev_def_hash text, prev_state text)
			 WHERE c.intent_id = u.intent_id AND c.gate_id = u.gate_id`,
			[
				ctx.ci?.sha ?? null,
				JSON.stringify(
					changes.map((c) => ({
						intent_id: c.intent_id,
						gate_id: c.gate_id,
						prev_def_hash: c.prev_def_hash,
						prev_state: c.prev_state
					}))
				)
			]
		);
	for (const c of changes) {
		await appendTrace(ctx, {
			about: [c.intent_id, c.gate_id],
			kind: 'decided',
			title: `${c.name} ${c.def_hash ? 'activated' : 'retired'} by the merge of PR #${pr}`
		});
	}
	return changes.map((c) => c.name);
}

/**
 * Puts back what an intent's merge replaced; its proposals stay for the next PR. I-296: where a
 * later merge put its own version on top, that one stays, and its undo now leads to what this one
 * replaced. Only a gate that still holds this intent's version goes back. I-379: with `sha`, only
 * what the merge at that main commit applied (the revert of that commit landed). Returns the gates
 * put back.
 */
export async function restoreGateChanges(ctx: OpContext, intent: string, sha?: string) {
	// b: what each applied change left on its gate (a retirement keeps the version it had) and what
	// it replaced. A later merge on top is re-linked to undo to what this one replaced; only a gate
	// that still holds what this merge left goes back.
	const restore = await ctx.db.query<{
		gate_id: string;
		prev_def_hash: string | null;
		prev_state: string;
	}>(
		`WITH b AS (
		   SELECT gate_id, prev_def_hash, prev_state, coalesce(def_hash, prev_def_hash) AS left_hash,
		     CASE WHEN def_hash IS NULL THEN 'retired' ELSE 'active' END AS left_state
		   FROM gate_change WHERE intent_id = $1 AND applied_at IS NOT NULL
		     AND ($2::text IS NULL OR applied_sha = $2)
		 ), relinked AS (
		   UPDATE gate_change l SET prev_def_hash = b.prev_def_hash, prev_state = b.prev_state
		   FROM b WHERE l.gate_id = b.gate_id AND l.intent_id <> $1 AND l.applied_at IS NOT NULL
		     AND l.prev_def_hash IS NOT DISTINCT FROM b.left_hash AND l.prev_state = b.left_state
		   RETURNING l.gate_id
		 )
		 SELECT b.gate_id, b.prev_def_hash, b.prev_state FROM b JOIN gate g ON g.id = b.gate_id
		 WHERE g.def_hash IS NOT DISTINCT FROM b.left_hash AND g.state = b.left_state
		   AND b.gate_id NOT IN (SELECT gate_id FROM relinked)`,
		[intent, sha ?? null]
	);
	for (const c of restore) await setVersion(ctx, c.gate_id, c.prev_def_hash, c.prev_state);
	await ctx.db.query(
		`UPDATE gate_change SET applied_at = NULL
		 WHERE intent_id = $1 AND ($2::text IS NULL OR applied_sha = $2)`,
		[intent, sha ?? null]
	);
	return restore.map((c) => c.gate_id);
}

/**
 * Points a gate at a version (null keeps the one it has) in a state. I-190: the version's title and
 * description become the gate's, so a gate says what its active version tests.
 */
async function setVersion(ctx: OpContext, gate: string, def_hash: string | null, state: string) {
	await ctx.db.query(
		`UPDATE gate g SET state = $3, def_hash = d.def_hash, runner = d.runner, spec = d.spec, rule = d.rule,
		   title = coalesce(d.title, g.title), description = coalesce(d.description, g.description),
		   activated_by = CASE WHEN $3 = 'active' THEN $4 ELSE g.activated_by END,
		   activated_at = CASE WHEN $3 = 'active' THEN now() ELSE g.activated_at END, updated_at = now()
		 FROM gate_def d WHERE g.id = $1 AND d.gate_id = g.id AND d.def_hash = coalesce($2, g.def_hash)`,
		[gate, def_hash, state, JUDGE]
	);
	// A gate that had no version before has none to point at: only its state goes back.
	await ctx.db.query('UPDATE gate SET state = $2 WHERE id = $1', [gate, state]);
}
