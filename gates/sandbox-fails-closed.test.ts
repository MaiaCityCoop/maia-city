// G (I-380) The gate sandbox fails closed. Before: when the sandbox could not be set up or proven,
// enterSandbox logged an error and measured anyway, as the runner's own user with network: the code
// under test could read the push job's environment (its OIDC request token) or write the results
// the PR's report job sends, and live was never told. Now: a run that asked for the sandbox and
// cannot have it measures nothing and exits 1, and every result says whether it ran sandboxed; the
// reporter drops one that does not, so the judge sees it as not measured.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** A PATH holding bun and nothing else: no sudo, so the sandbox cannot be set up. */
function bunOnly() {
	const bin = mkdtempSync(join(tmpdir(), 'maia-nosudo-'));
	symlinkSync(process.execPath, join(bin, 'bun'));
	return bin;
}

test('a sandbox that cannot be had is an error, never a run without it', () => {
	const bin = bunOnly();
	const ws = mkdtempSync(join(tmpdir(), 'maia-ws-'));
	try {
		const code = `
			const s = await import(${JSON.stringify(resolve('scripts/gate-sandbox.ts'))});
			let threw = false;
			try { s.enterSandbox(${JSON.stringify(ws)}, ${JSON.stringify(join(ws, 'out'))}); }
			catch { threw = true; }
			console.log(JSON.stringify({ threw, on: s.sandboxOn() }));
		`;
		const r = spawnSync(join(bin, 'bun'), ['-e', code], {
			env: { PATH: bin, HOME: ws, MAIA_GATE_SANDBOX: '1' },
			timeout: 30_000
		});
		const last = String(r.stdout).trim().split('\n').at(-1) ?? '';
		expect({ said: last, err: String(r.stderr).slice(-500) }).toMatchObject({
			said: JSON.stringify({ threw: true, on: true })
		});
	} finally {
		rmSync(bin, { recursive: true, force: true });
		rmSync(ws, { recursive: true, force: true });
	}
});

test('the measuring job exits 1 and runs no gate when the sandbox is unavailable', () => {
	const bin = bunOnly();
	const root = mkdtempSync(join(tmpdir(), 'maia-measure-'));
	const ws = join(root, 'ws');
	const plan = join(root, 'plan');
	const out = join(root, 'out');
	const marker = join(root, 'ran');
	try {
		mkdirSync(join(ws, 'gates'), { recursive: true });
		mkdirSync(join(plan, 'sources'), { recursive: true });
		const source = `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x'); console.log(0);\n`;
		const hash = 'a'.repeat(64);
		writeFileSync(join(plan, 'sources', hash), source);
		const gate = {
			gate_id: '00000000-0000-4000-8000-000000000001',
			name: 'G-0',
			title: 'Planted',
			def_hash: 'b'.repeat(64),
			runner: 'metric',
			spec: { path: 'gates/planted.ts' },
			rule: '== 0',
			source_hash: hash
		};
		writeFileSync(
			join(plan, 'plan.json'),
			JSON.stringify({
				commit: 'c'.repeat(40),
				ref: 'refs/pull/1/merge',
				intent: null,
				gates: [gate]
			})
		);
		const r = spawnSync(
			join(bin, 'bun'),
			[resolve('scripts/gate-runner.ts'), '--measure', ws, plan, out],
			{ env: { PATH: bin, HOME: root, MAIA_GATE_SANDBOX: '1' }, timeout: 60_000 }
		);
		expect({
			code: r.status,
			ran: existsSync(marker),
			results: existsSync(join(out, 'results-1.json'))
		}).toEqual({ code: 1, ran: false, results: false });
	} finally {
		rmSync(bin, { recursive: true, force: true });
		rmSync(root, { recursive: true, force: true });
	}
});

test('the reporter sends only results that ran in the sandbox', async () => {
	const { acceptResults } = await import('../scripts/gate-results');
	const plan = [
		{ gate_id: 'g1', def_hash: 'h1' },
		{ gate_id: 'g2', def_hash: 'h2' },
		{ gate_id: 'g3', def_hash: 'h3' }
	];
	const kept = acceptResults(plan, [
		{ gate_id: 'g1', def_hash: 'h1', value: 1, ms: 5, log: '', sandboxed: true },
		{ gate_id: 'g2', def_hash: 'h2', value: 1, ms: 5, log: '', sandboxed: false },
		{ gate_id: 'g3', def_hash: 'h3', value: 1, ms: 5, log: '' } as never
	]);
	expect(kept.map((r) => [r.gate_id, r.sandboxed])).toEqual([['g1', true]]);
});

test('every measured result says whether it ran sandboxed, and the judge is told', async () => {
	const runner = await Bun.file('scripts/gate-runner.ts').text();
	const sandbox = await Bun.file('scripts/gate-sandbox.ts').text();
	expect({
		// One result shape: the measuring job's and the push job's carry the sandbox's state.
		carried: /sandboxed: sandboxOn\(\)/.test(runner),
		// The wire to the judge carries it.
		told: /const wire = \(\{[^}]*\bsandboxed\b[^}]*\}: Result\)/.test(runner),
		// No fallback that turns the sandbox off after it was asked for.
		fallback: /\bon = false\b/.test(sandbox)
	}).toEqual({ carried: true, told: true, fallback: false });
});
