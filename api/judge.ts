// The judge (I-1): the only code that writes verdicts and baselines. CI reports a
// measurement; the judge checks it against the active gate version and decides.
import type { CiClaims } from './ci';
import { improves, judgeValue } from './gates/rule';
import { appendTrace, storeBlob } from './ops/intents';
import { OpError, type OpContext } from './ops/registry';

/** Names the judge that wrote a verdict; bump when the judging logic changes. */
export const JUDGE = 'judge-v1';
const MAX_LOG = 1024 * 1024;

export type Report = {
	gate_id: string;
	def_hash: string;
	value: number;
	ms?: number;
	log?: string;
};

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
				reason
			]
		);
		return id;
	};
	const reject = async (reason: string): Promise<never> => {
		if (gate) await measure('rejected', reason, null);
		throw new OpError(400, `rejected: ${reason}`);
	};

	if (!gate) throw new OpError(404, 'not_found');
	if (gate.state !== 'active') return reject('inactive');
	if (gate.def_hash !== r.def_hash) return reject('stale_def');
	if (!Number.isFinite(r.value)) return reject('bad_value');

	let logHash: string | null = null;
	if (r.log) {
		const bytes = new TextEncoder().encode(r.log).slice(0, MAX_LOG);
		logHash = await storeBlob(ctx, bytes, 'text/plain');
	}
	const [def] = await ctx.db.query<{ tolerance: number }>(
		'SELECT tolerance FROM gate_def WHERE def_hash = $1',
		[r.def_hash]
	);
	const [last] = await ctx.db.query<{ value: number }>(
		'SELECT value FROM baseline WHERE gate_id = $1 ORDER BY at DESC LIMIT 1',
		[gate.id]
	);
	const baseline = last ? Number(last.value) : null;
	const { limit, pass } = judgeValue(gate.rule, r.value, baseline, Number(def?.tolerance ?? 0));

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
			r.value,
			pass,
			JUDGE,
			measurementId,
			limit,
			ci.ref,
			ci.pr
		]
	);

	// The ratchet: only main moves it, only when the value passes and is strictly better. next
	// reports too (I-56) but never moves a baseline.
	let tightened = false;
	if (
		ci.event === 'push' &&
		ci.ref === 'refs/heads/main' &&
		pass &&
		improves(gate.rule, r.value, baseline)
	) {
		await ctx.db.query(
			'INSERT INTO baseline (id, gate_id, value, commit_sha) VALUES ($1, $2, $3, $4)',
			[crypto.randomUUID(), gate.id, r.value, ci.sha]
		);
		await ctx.db.query('UPDATE gate SET baseline = $2, updated_at = now() WHERE id = $1', [
			gate.id,
			r.value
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
				outcome: pass ? 'ok' : 'fail',
				resources: [{ kind: 'commit', title: `Measured commit`, locator: ci.sha }]
			});
	}

	return {
		verdict: verdictId,
		gate: `G-${gate.seq}`,
		value: r.value,
		limit,
		pass,
		baseline,
		tightened,
		commit: ci.sha
	};
}
