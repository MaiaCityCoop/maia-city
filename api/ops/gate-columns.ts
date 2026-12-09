/** I-181: every column of a gate and of a gate_def row, named (no SELECT *). */
const GATE_FIELDS =
	'id, seq, title, description, runner, spec, rule, strength, scope, baseline, def_hash, owner, created_at, updated_at, state, activated_by, activated_at, skill_id'.split(
		', '
	);
const DEF_FIELDS =
	'def_hash, gate_id, runner, spec, rule, tolerance, source_hash, created_by, created_at, title, description'.split(
		', '
	);
export const G_GATE_ROW = GATE_FIELDS.map((c) => `g.${c}`).join(', ');
export const DEF_ROW = DEF_FIELDS.join(', ');
export const D_DEF_ROW = DEF_FIELDS.map((c) => `d.${c}`).join(', ');
