// G-2 Ratchet only tightens. A gate source: stored on live by hash, run by the gate runner.
import { expect, test } from 'bun:test';
import { improves, isLooser, judgeValue, limitFor, parseRule } from '../api/gates/rule';

test('the baseline only ever tightens the limit', () => {
	for (const [rule, baseline, tol] of [
		['<= 1000', 800, 0.05],
		['<= 1000', 1200, 0],
		['>= 0.5', 0.9, 0.1],
		['>= 0.5', 0.2, 0]
	] as const) {
		const r = parseRule(rule);
		const limit = limitFor(r, baseline, tol);
		if (r.op === '<=') expect(limit).toBeLessThanOrEqual(r.target);
		else expect(limit).toBeGreaterThanOrEqual(r.target);
	}
});

test('a value passes only within the tightened limit', () => {
	expect(judgeValue('<= 1000', 820, 800, 0.05).pass).toBe(true);
	expect(judgeValue('<= 1000', 841, 800, 0.05).pass).toBe(false);
	expect(judgeValue('== 1', 1, 0, 0).pass).toBe(true);
	expect(judgeValue('== 1', 0, null, 0).pass).toBe(false);
	expect(judgeValue('<= 10', Number.NaN, null).pass).toBe(false);
});

test('only a strictly better value moves the baseline', () => {
	expect(improves('<= 1000', 790, 800)).toBe(true);
	expect(improves('<= 1000', 800, 800)).toBe(false);
	expect(improves('>= 0.5', 0.95, 0.9)).toBe(true);
	expect(improves('== 1', 1, 0)).toBe(false);
});

test('a looser rule is recognised in every direction', () => {
	expect(isLooser('<= 1200', '<= 1000')).toBe(true);
	expect(isLooser('<= 900', '<= 1000')).toBe(false);
	expect(isLooser('<= 1000', '< 1000')).toBe(true);
	expect(isLooser('>= 0.4', '>= 0.5')).toBe(true);
	expect(isLooser('>= 0.6', '>= 0.5')).toBe(false);
	expect(isLooser('>= 1', '<= 1')).toBe(true);
	expect(isLooser('== 2', '== 1')).toBe(true);
	expect(isLooser('== 1', '== 1')).toBe(false);
});
