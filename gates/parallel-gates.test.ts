// G (I-66) Gates are measured side by side, and the runner asks the judge before measuring.
// 2026-12-07: a PR's gates took 96 s measured one after another, the same tree was measured on
// the PR, in the merge queue, on main and on next. Now every runner path asks gate.reuse first
// (the judge decides, G tested-once) and measures what is left in parallel, one gate per core,
// with every locked source placed before any gate runs.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { inParallel } from '../scripts/pool';

test('inParallel keeps several in flight and returns results in order', async () => {
	let inFlight = 0;
	let most = 0;
	const done: number[] = [];
	const out = await inParallel([5, 1, 4, 2, 3, 0], 3, async (x) => {
		inFlight++;
		most = Math.max(most, inFlight);
		// Finishing order differs from input order: later items resolve first.
		for (let i = 0; i < x * 3; i++) await Promise.resolve();
		inFlight--;
		done.push(x);
		return x * 10;
	});
	expect(out).toEqual([50, 10, 40, 20, 30, 0]);
	expect(most).toBe(3);
	expect(done).not.toEqual([5, 1, 4, 2, 3, 0]);
	expect(await inParallel([], 4, async (x: number) => x)).toEqual([]);
	expect(await inParallel([1, 2], 8, async (x) => x)).toEqual([1, 2]);
});

const src = readFileSync('scripts/gate-runner.ts', 'utf8');
const block = (start: string) => {
	const from = src.slice(src.indexOf(start));
	return from.slice(0, from.indexOf('\n}\n'));
};

test('the runner measures in parallel after placing every source', () => {
	const all = block('async function measureAll(');
	expect(all).toMatch(/inParallel\(/);
	expect(all.indexOf('placeSource(')).toBeLessThan(all.indexOf('inParallel('));
	expect(src).toMatch(/availableParallelism\(\)/);
	expect(src).not.toMatch(/Bun\.spawnSync\(cmd/);
	// The PR measuring job and the push job both measure through measureAll.
	expect(block("if (MODE === 'measure')")).toMatch(/measureAll\(/);
	expect(block('async function measureGates(')).toMatch(/measureAll\(/);
});

test('every runner path asks the judge whether the tree is already judged', () => {
	expect(src).toContain("'gate.reuse'");
	expect(block('async function measureGates(')).toMatch(/reuse\(\)/);
	expect(block("if (MODE === 'plan')")).toMatch(/reuse\(\)/);
	const report = block("if (MODE === 'report')");
	expect(report.indexOf('reuse()')).toBeGreaterThan(-1);
	expect(report.indexOf('reuse()')).toBeLessThan(report.indexOf('reportAll('));
});
