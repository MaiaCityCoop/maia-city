// I-105: agents share one login's GitHub requests, so waiting for a PR is slow and shared.
import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('one wait helper: 30 s apart, shared per PR, backing off below 500', async () => {
	const { waitPr } = await import('../scripts/wait-pr');
	const dir = mkdtempSync(join(tmpdir(), 'maia-wait-'));
	let calls = 0;
	const slept: number[] = [];
	const answers = [4000, 400, 400].map((remaining, i) => ({
		state: 'OPEN',
		failed: [],
		pending: i < 2 ? ['ci'] : [],
		passed: i < 2 ? [] : ['ci'],
		remaining
	}));
	let time = 0;
	const deps = {
		dir,
		now: () => time,
		read: () => answers[calls++],
		sleep: async (ms: number) => void (time += slept[slept.push(ms) - 1])
	};
	expect((await waitPr(7, deps)).remaining).toBe(400);
	expect(slept[0]).toBeGreaterThanOrEqual(30_000);
	expect(slept[1]).toBeGreaterThanOrEqual(300_000);
	await waitPr(7, deps);
	expect(calls).toBe(3);
});

test('no script, workflow or mod watches GitHub faster than every 30 s', () => {
	const files = [
		...new Bun.Glob('{scripts,mods,.github}/**/*.{ts,tsx,sh,yml,json}').scanSync({ dot: true })
	];
	const watch = /gh\W+(run\W+watch|pr\W+checks\b[^\n]*--watch)[^\n]*/g;
	const fast = [...files, 'package.json'].flatMap((f) =>
		[...readFileSync(f, 'utf8').matchAll(watch)]
			.filter((m) => !(Number(/(--interval|-i)\W+(\d+)/.exec(m[0])?.[2]) >= 30))
			.map((m) => `${f}: ${m[0]}`)
	);
	expect(fast).toEqual([]);
});
