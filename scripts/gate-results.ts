// I-53: what the measuring job hands the reporting job. The measuring job runs PR code, so the
// reporter trusts none of it beyond numbers: it keeps one finite value per gate that the judge's
// fresh plan names, under the planned version, and drops everything else.
export type Planned = { gate_id: string; def_hash: string };
export type Result = Planned & { value: number; ms: number; log: string };

export function acceptResults<P extends Planned>(plan: P[], results: Result[]) {
	const wanted = new Set(plan.map((g) => `${g.gate_id} ${g.def_hash}`));
	const seen = new Set<string>();
	const kept: Result[] = [];
	for (const r of Array.isArray(results) ? results : []) {
		const key = `${r?.gate_id} ${r?.def_hash}`;
		if (!wanted.has(key) || seen.has(r.gate_id) || !Number.isFinite(r.value)) continue;
		seen.add(r.gate_id);
		kept.push({
			gate_id: r.gate_id,
			def_hash: r.def_hash,
			value: r.value,
			ms: Number.isInteger(r.ms) && r.ms >= 0 ? r.ms : 0,
			log: String(r.log ?? '').slice(-1024 * 1024)
		});
	}
	return kept;
}
