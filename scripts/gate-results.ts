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

/** Every gate run ends by itself after this long (the process is killed). */
export const GATE_TIMEOUT_MS = 60_000;

/**
 * How a test gate runs. bun's own per-test and hook limit is 5 s: with gates measured side by
 * side (I-66), a test that boots a local database in beforeAll can take longer and failed as
 * '(unnamed)' on main (2026-12-07). The gate's limit is the process's 60 s, not bun's 5 s.
 */
export function testCommand(spec: { path: string; name?: string }) {
	return [
		'bun',
		'test',
		'--timeout',
		String(GATE_TIMEOUT_MS),
		spec.path,
		...(spec.name ? ['-t', spec.name] : [])
	];
}
