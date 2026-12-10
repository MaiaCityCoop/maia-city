// I-222 (I-211 item 4, ladder family 5): the judge reads the runtime invariant count on next and
// requires it to hold. What this pins:
//   - /health answers how many runtime invariants broke in the serving process (invariantStats'
//     total), a number only: no invariant name, op or person.
//   - a runtime gate (runner 'runtime', spec.path runtime/invariants) is reported, never measured:
//     the plan never hands it to a measuring job, and it only bounds the count from above.
//   - runtime.report, called by the next push job, judges every active runtime gate with the
//     count; only a push to next may report, and a count over the rule fails the gate.
//   - the next push job reads the count after the smoke run and reports it before it proposes.
//   - a gate measured only after merge (duration, runtime) is not open work on its own PR.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';
import { activeGate } from '../test/helpers/active-gate';

let run: (name: string, input?: object) => Promise<any>;
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
const admin: User = { id: 'u-rt', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-runtime-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, admin);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
});
afterAll(() => stop());

let n = 0;
const push = (branch: 'main' | 'next' | 'live'): CiClaims => ({
	sha: (0xa000 + ++n).toString(16).padStart(40, '0'),
	ref: `refs/heads/${branch}`,
	pr: null,
	event: 'push',
	branch,
	runId: `rt${n}`
});

const runtimeGate = (path = 'runtime/invariants', rule = '== 0') =>
	activeGate(admin, {
		title: 'No runtime invariant breaks on next',
		runner: 'runtime',
		strength: 'measured',
		scope: 'global',
		spec: { path },
		rule,
		source: {
			base64: Buffer.from('Runtime invariants broken on next, read from /health.').toString(
				'base64'
			)
		}
	});

test('/health answers the count of broken runtime invariants, a number only', async () => {
	const { app } = await import('../api/index');
	const { config } = await import('../api/config');
	const { invariant, invariantStats } = await import('../api/invariant');
	const read = async () => (await (await app.request('/health')).json()) as Record<string, unknown>;
	const before = await read();
	expect(before.invariants).toBe(invariantStats().total);
	config.strictInvariants = false;
	try {
		invariant(false, 'gate.runtime-sample');
	} finally {
		config.strictInvariants = true;
	}
	const after = await read();
	expect(after.invariants).toBe((before.invariants as number) + 1);
	expect(JSON.stringify(after)).not.toContain('gate.runtime-sample');
});

test('runtime.report on next judges every active runtime gate; a broken invariant fails it', async () => {
	const g = await runtimeGate();
	const seq = `G-${(await run('gate.get', { id: g.id })).seq}`;
	const clean = await ci('runtime.report', { invariants: 0 }, push('next'));
	expect(clean.verdicts.map((v: { gate: string; pass: boolean }) => [v.gate, v.pass])).toEqual([
		[seq, true]
	]);
	const broken = await ci('runtime.report', { invariants: 2 }, push('next'));
	expect(broken.verdicts.map((v: { value: number; pass: boolean }) => [v.value, v.pass])).toEqual([
		[2, false]
	]);
	// Reported on next only: main measures, live serves what next already passed.
	await expect(ci('runtime.report', { invariants: 0 }, push('main'))).rejects.toThrow('next_only');
	await expect(ci('runtime.report', { invariants: 0 }, push('live'))).rejects.toThrow('next_only');
	await expect(
		ci(
			'runtime.report',
			{ invariants: 0 },
			{ sha: 'e'.repeat(40), ref: 'refs/pull/9/merge', pr: 9, event: 'pull_request', runId: 'p' }
		)
	).rejects.toThrow(/(next|push)_only/);
	await expect(ci('runtime.report', { invariants: -1 }, push('next'))).rejects.toThrow();
});

test('a runtime gate is reported, never measured, and only bounds the count from above', async () => {
	const plan = await ci('gate.plan', {}, push('main'));
	expect(plan.gates.some((x: { runner: string }) => x.runner === 'runtime')).toBe(false);
	await expect(runtimeGate('runtime/other')).rejects.toThrow('bad_input');
	await expect(runtimeGate('runtime/invariants', '>= 1')).rejects.toThrow('bad_input');
});

test('a gate measured only after merge is not open work on its own PR', async () => {
	const { RUNNABLE, POST_MERGE } = await import('../api/ops/open-work');
	expect(RUNNABLE).toEqual(['test', 'metric', 'proof']);
	expect(POST_MERGE).toEqual(['duration', 'runtime', 'divergence']);
	const intent = (await run('intent.create', { title: 'Defines a runtime gate' })) as {
		id: string;
	};
	await run('gate.define', {
		intent: intent.id,
		title: 'No runtime invariant breaks on next (proposed)',
		runner: 'runtime',
		strength: 'measured',
		spec: { path: 'runtime/invariants' },
		rule: '== 0',
		source: { base64: Buffer.from('proposed').toString('base64') }
	});
	const { openWork } = await import('../api/ops/open-work');
	const { getAdapters } = await import('../api/adapters');
	const ctx = { db: getAdapters().db } as Parameters<typeof openWork>[0];
	expect(await openWork(ctx, intent.id)).toEqual([]);
});

test('the next push job reads the count after the smoke run and reports it before proposing', () => {
	const runner = readFileSync(new URL('../scripts/gate-runner.ts', import.meta.url), 'utf8');
	const smoke = runner.indexOf('await smoke(ENV_API.next');
	const read = runner.indexOf('await invariantCount(ENV_API.next');
	const report = runner.indexOf("'runtime.report'");
	const propose = runner.indexOf('await propose(carried)');
	expect([smoke, read, report, propose].every((i) => i > 0)).toBe(true);
	expect(smoke < read && read < report && report < propose).toBe(true);
	const smokeSrc = readFileSync(new URL('../scripts/smoke.ts', import.meta.url), 'utf8');
	expect(smokeSrc).toMatch(/export async function invariantCount\(/);
});

// I-229: live serves runtime.report and the runtime gate is active, so a report that does not
// arrive is an error, not a warning: the train never moves on with the runtime gate unjudged.
test('the next push job reports the runtime count without tolerating a missing runtime.report', () => {
	const runner = readFileSync(new URL('../scripts/gate-runner.ts', import.meta.url), 'utf8');
	expect(runner).not.toMatch(/tolerant\(\s*'runtime\.report'/);
	expect(runner).toMatch(/callLive<\{ verdicts: Verdict\[\] \}>\('runtime\.report'/);
});
