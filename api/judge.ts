// The judge (I-1): the only code that writes verdicts and baselines. CI reports a
// measurement; the judge checks it against the active gate version and decides.
import type { CiClaims } from './ci';
import { CI_CHECK_NAME, getForge } from './forge';
import { improves, judgeValue } from './gates/rule';
import { proposedChanges } from './ops/gate-changes';
import { appendTrace, storeBlob } from './ops/intents';
import { OpError, type OpContext } from './ops/registry';

/** Names the judge that wrote a verdict; bump when the judging logic changes. */
export const JUDGE = 'judge-v2';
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

export async function judgeReport(ctx: OpContext, ci: CiClaims, r: Report) {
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
	const { limit, pass } = judgeValue(gate.rule, judged, baseline, Number(def?.tolerance ?? 0));

	// I-75: a log is kept only for a failing verdict, where someone reads why; a pass needs none.
	const logHash =
		r.log && !pass
			? await storeBlob(ctx, new TextEncoder().encode(r.log).slice(0, MAX_LOG), 'text/plain')
			: null;

	const measurementId = await measure('accepted', null, logHash);
	const verdictId = crypto.randomUUID();
	await ctx.db.query(
		`INSERT INTO verdict (id, gate_id, def_hash, commit_sha, value, pass, judge, measurement_id, limit_value, ref, pr_number)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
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
			ci.pr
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

	// Every verdict on a PR lands in its intent's trace.
	if (ci.pr != null) {
		const [intent] = await ctx.db.query<{ id: string }>(
			'SELECT id FROM intent WHERE pr_number = $1',
			[ci.pr]
		);
		if (intent)
			await appendTrace(ctx, {
				about: [intent.id],
				kind: 'measured',
				title: `G-${gate.seq} ${gate.title}: ${pass ? 'pass' : 'fail'}`.slice(0, 200),
				description: `${r.value} against ${gate.rule.split(' ')[0]} ${limit} on ${ci.sha.slice(0, 7)}`,
				summary: `Measured commit ${ci.sha}.`,
				outcome: pass ? 'ok' : 'fail'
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

type Planned = { gate_id: string; name: string; def_hash: string };
type Earlier = { id: string; gate_id: string; def_hash: string; value: number; commit_sha: string };

/** Commits with the same tree as the run's: itself (other refs), its parents (a promotion's merge) and the PR's last judged commit. */
async function sameTree(ctx: OpContext, ci: CiClaims): Promise<string[]> {
	const forge = getForge();
	if (!forge?.commit) return [];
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
		const c = await forge.commit(sha).catch(() => null);
		if (c?.tree === me.tree) same.push(sha);
	}
	return same;
}

/** The newest verdict of each planned gate version on these commits (and refs, if given). */
async function newest(ctx: OpContext, gates: Planned[], shas: string[], ref?: string) {
	const rows = await ctx.db.query<Earlier & { pass: boolean }>(
		`SELECT DISTINCT ON (gate_id, def_hash) id, gate_id, def_hash, value, pass, commit_sha FROM verdict
		 WHERE commit_sha = ANY($1::text[]) AND def_hash = ANY($2::text[]) AND ($3::text IS NULL OR ref = $3)
		 ORDER BY gate_id, def_hash, at DESC, xmin::text::bigint DESC`,
		[shas, gates.map((g) => g.def_hash), ref ?? null]
	);
	return new Map(rows.map((v) => [`${v.gate_id} ${v.def_hash}`, v]));
}

/**
 * I-66: a tree is measured once. The judge alone decides, from verdicts it recorded itself: each
 * planned gate whose newest verdict on a commit with the same git tree (asked of GitHub, never of
 * the run), at its active version, still passes against today's baseline is judged again for this
 * run's commit and ref. I-95: per gate, so one new or changed gate, a failed or missing verdict or a
 * tighter baseline means measuring that gate only; `missing` names the gates left to measure.
 */
export async function reuseVerdicts(ctx: OpContext, ci: CiClaims, gates: Planned[]) {
	const key = (g: { gate_id: string; def_hash: string }) => `${g.gate_id} ${g.def_hash}`;
	// Gates this run's own commit and ref already passed need nothing more.
	const own = await newest(ctx, gates, [ci.sha], ci.ref);
	const todo = gates.filter((g) => !own.get(key(g))?.pass);
	if (!todo.length) return { reused: true, from: [ci.sha], missing: [], verdicts: [] };
	const shas = await sameTree(ctx, ci);
	const earlier = shas.length
		? await newest(ctx, todo, shas)
		: new Map<string, Earlier & { pass: boolean }>();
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
		const v = earlier.get(key(g));
		const r = ruleOf.get(g.gate_id);
		if (!v || !v.pass || !r) return false;
		const base = r.baseline == null ? null : Number(r.baseline);
		return judgeValue(r.rule, Number(v.value), base, Number(r.tolerance ?? 0)).pass;
	};
	const verdicts = [];
	const from = new Set<string>();
	for (const g of todo.filter(stillPasses)) {
		const v = earlier.get(key(g))!;
		from.add(v.commit_sha);
		const log = `Reused: verdict ${v.id} on ${v.commit_sha}, the same tree (I-66).`;
		verdicts.push({
			gate_id: g.gate_id,
			...(await judgeReport(ctx, ci, { ...g, value: Number(v.value), log, reusedFrom: v.id }))
		});
	}
	const missing = todo.filter((g) => !stillPasses(g)).map((g) => g.name);
	return { reused: !missing.length, from: [...from], missing, verdicts };
}

/** The commit's git tree, asked of GitHub; never taken from the run. */
async function treeOf(sha: string): Promise<string> {
	const forge = getForge();
	if (!forge?.commit) throw new OpError(400, 'no_forge');
	const c = await forge.commit(sha).catch(() => null);
	if (!c) throw new OpError(404, 'unknown_commit');
	return c.tree;
}

/** Posts 'maia ci' on a commit, through the App (I-68). */
async function postCi(sha: string, pass: boolean, summary: string) {
	await getForge()?.check({
		sha,
		name: CI_CHECK_NAME,
		conclusion: pass ? 'success' : 'failure',
		title: pass ? 'CI passed this tree on main' : 'CI has not passed this tree',
		summary
	});
}

/**
 * I-68: CI passed on a push to main. The judge records the commit with the tree GitHub names for
 * it and posts 'maia ci' on it: the next promotion PR's head is exactly this commit.
 */
export async function recordCiPass(ctx: OpContext, ci: CiClaims) {
	const tree = await treeOf(ci.sha);
	await ctx.db.query(
		`INSERT INTO ci_pass (commit_sha, tree_sha, run_id) VALUES ($1, $2, $3)
		 ON CONFLICT (commit_sha) DO NOTHING`,
		[ci.sha, tree, ci.runId]
	);
	await postCi(ci.sha, true, `CI run ${ci.runId} passed ${ci.sha} on main (tree ${tree}).`);
	return { commit: ci.sha, tree };
}

/**
 * I-68: a push to next. When CI passed a main commit with the same tree, the judge posts 'maia ci'
 * success on this next commit (the live promotion PR's head); otherwise failure, with why.
 */
export async function carryCiPass(ctx: OpContext, ci: CiClaims) {
	const tree = await treeOf(ci.sha);
	const [hit] = await ctx.db.query<{ commit_sha: string }>(
		'SELECT commit_sha FROM ci_pass WHERE tree_sha = $1 ORDER BY at DESC LIMIT 1',
		[tree]
	);
	await postCi(
		ci.sha,
		!!hit,
		hit
			? `Same tree as ${hit.commit_sha}, which CI passed on main.`
			: `No CI pass on main has tree ${tree}.`
	);
	return { commit: ci.sha, tree, pass: !!hit, from: hit?.commit_sha ?? null };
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
	for (const c of changes) {
		await setVersion(ctx, c.gate_id, c.def_hash, c.def_hash ? 'active' : 'retired');
		await ctx.db.query(
			`UPDATE gate_change SET applied_at = now(), prev_def_hash = $3, prev_state = $4,
			   applied_sha = $5 WHERE intent_id = $1 AND gate_id = $2`,
			[c.intent_id, c.gate_id, c.prev_def_hash, c.prev_state, ctx.ci?.sha ?? null]
		);
		await appendTrace(ctx, {
			about: [c.intent_id, c.gate_id],
			kind: 'decided',
			title: `${c.name} ${c.def_hash ? 'activated' : 'retired'} by the merge of PR #${pr}`
		});
	}
	return changes.map((c) => c.name);
}

/** Puts back what an intent's merge replaced; its proposals stay for the next PR. */
export async function restoreGateChanges(ctx: OpContext, intent: string) {
	const changes = await ctx.db.query<{
		gate_id: string;
		prev_def_hash: string | null;
		prev_state: string;
	}>(
		`SELECT gate_id, prev_def_hash, prev_state FROM gate_change
		 WHERE intent_id = $1 AND applied_at IS NOT NULL`,
		[intent]
	);
	for (const c of changes) await setVersion(ctx, c.gate_id, c.prev_def_hash, c.prev_state);
	await ctx.db.query('UPDATE gate_change SET applied_at = NULL WHERE intent_id = $1', [intent]);
}

/** Points a gate at a version (null keeps the one it has) in a state. */
async function setVersion(ctx: OpContext, gate: string, def_hash: string | null, state: string) {
	await ctx.db.query(
		`UPDATE gate g SET state = $3, def_hash = d.def_hash, runner = d.runner, spec = d.spec, rule = d.rule,
		   activated_by = CASE WHEN $3 = 'active' THEN $4 ELSE g.activated_by END,
		   activated_at = CASE WHEN $3 = 'active' THEN now() ELSE g.activated_at END, updated_at = now()
		 FROM gate_def d WHERE g.id = $1 AND d.gate_id = g.id AND d.def_hash = coalesce($2, g.def_hash)`,
		[gate, def_hash, state, JUDGE]
	);
	// A gate that had no version before has none to point at: only its state goes back.
	await ctx.db.query('UPDATE gate SET state = $2 WHERE id = $1', [gate, state]);
}
