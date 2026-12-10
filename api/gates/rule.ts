// The one pass rule for gates. The judge (api/judge.ts) is its only caller that writes;
// views use it read-only to explain a verdict.

export type Op = '>=' | '<=' | '==' | '>' | '<';
export type Rule = { op: Op; target: number };

export function parseRule(rule: string): Rule {
	const m = /^(>=|<=|==|>|<) (-?[0-9.]+)$/.exec(rule.trim());
	if (!m || !Number.isFinite(Number(m[2]))) throw new Error(`bad rule: ${rule}`);
	return { op: m[1] as Op, target: Number(m[2]) };
}

/** Which way is stricter: lower values for <= and <, higher for >= and >, none for ==. */
export const direction = (op: Op): 'lower' | 'higher' | 'exact' =>
	op === '<=' || op === '<' ? 'lower' : op === '>=' || op === '>' ? 'higher' : 'exact';

/** The value a measurement is held to: the rule's target, tightened by the baseline. */
export function limitFor(rule: Rule, baseline: number | null, tolerance = 0): number {
	if (baseline == null) return rule.target;
	const d = direction(rule.op);
	if (d === 'lower') return Math.min(rule.target, baseline * (1 + tolerance));
	if (d === 'higher') return Math.max(rule.target, baseline * (1 - tolerance));
	return rule.target;
}

export function compare(value: number, op: Op, limit: number): boolean {
	switch (op) {
		case '<=':
			return value <= limit;
		case '<':
			return value < limit;
		case '>=':
			return value >= limit;
		case '>':
			return value > limit;
		case '==':
			return value === limit;
	}
}

/** Judges one value: the limit it was held to and whether it passed. */
export function judgeValue(rule: string, value: number, baseline: number | null, tolerance = 0) {
	const r = parseRule(rule);
	const limit = limitFor(r, baseline, tolerance);
	// I-207: a strict rule held to its baseline must still accept the baseline it reached.
	const op = limit === r.target ? r.op : r.op === '<' ? '<=' : r.op === '>' ? '>=' : r.op;
	return { limit, pass: Number.isFinite(value) && compare(value, op, limit) };
}

/**
 * I-240: judges a PR's value by the PR's own change. `base` is main's value at the PR's merge base
 * (the merge commit's first parent), or null when main never judged it. A value no worse than the
 * base passes even if main's baseline tightened meanwhile; never past the rule's own target, and an
 * exact rule is held to its target alone. I-353: a main push passes its first parent's passing value
 * the same way, so a later commit whose run finished first cannot turn it red; the baseline still
 * only tightens (G-2).
 */
export function judgeChange(
	rule: string,
	value: number,
	baseline: number | null,
	base: number | null,
	tolerance = 0
) {
	const held = judgeValue(rule, value, baseline, tolerance);
	const d = direction(parseRule(rule).op);
	if (held.pass || base == null || !Number.isFinite(base) || d === 'exact') return held;
	const limit = d === 'lower' ? Math.max(held.limit, base) : Math.min(held.limit, base);
	const noWorse = d === 'lower' ? value <= limit : value >= limit;
	return { limit, pass: noWorse && judgeValue(rule, value, null).pass };
}

/** True if `value` is strictly better than `baseline` in the rule's direction. */
export function improves(rule: string, value: number, baseline: number | null): boolean {
	const d = direction(parseRule(rule).op);
	if (d === 'exact') return false;
	if (baseline == null) return true;
	return d === 'lower' ? value < baseline : value > baseline;
}

/**
 * I-396: the most ratchet slack an agent may give a new gate (5%). More is a person's decision, as
 * G-162's 0.99 was; a new version can never raise it (refuseLooser).
 */
export const TOLERANCE_CAP = 0.05;

/** True if `next` would accept something `prev` rejects: a looser rule. */
export function isLooser(next: string, prev: string): boolean {
	const a = parseRule(prev);
	const b = parseRule(next);
	// I-207: an exact rule accepts one value; it is looser only if prev rejects that value.
	if (b.op === '==') return !compare(b.target, a.op, a.target);
	const da = direction(a.op);
	if (da !== direction(b.op)) return true;
	if (da === 'lower')
		return b.target > a.target || (b.target === a.target && a.op === '<' && b.op === '<=');
	if (da === 'higher')
		return b.target < a.target || (b.target === a.target && a.op === '>' && b.op === '>=');
	return b.target !== a.target;
}
