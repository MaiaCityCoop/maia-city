import { expect, test } from 'bun:test';
import { backoffDelay, retry } from '../scripts/retry';

test('delays grow exponentially, capped, with jitter in [0, cap]', () => {
	const at = (n: number, r: number) =>
		backoffDelay(n, { baseMs: 100, maxMs: 1000, random: () => r });
	expect([1, 2, 3, 4, 5].map((n) => at(n, 1))).toEqual([100, 200, 400, 800, 1000]);
	expect(at(3, 0)).toBe(0);
	expect(at(3, 0.5)).toBe(200);
});

test('retries until success, sleeping the jittered delays', async () => {
	const slept: number[] = [];
	const r = await retry(
		async (n) => {
			if (n < 3) throw new Error(`fail ${n}`);
			return n;
		},
		{ attempts: 5, baseMs: 100, random: () => 0.5, sleep: async (ms) => void slept.push(ms) }
	);
	expect(r).toBe(3);
	expect(slept).toEqual([50, 100]);
});

test('gives up after the attempts and rethrows the last error', async () => {
	let calls = 0;
	const p = retry(
		async () => {
			calls++;
			throw new Error('down');
		},
		{ attempts: 3, baseMs: 1, sleep: async () => {} }
	);
	await expect(p).rejects.toThrow('down');
	expect(calls).toBe(3);
});
