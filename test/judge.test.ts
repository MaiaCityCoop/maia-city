// The judge end to end: plan, sources, reports, verdicts, ratchet, trace; and who may call.
import { beforeAll, expect, test } from 'bun:test';
import { activeGate } from './helpers/active-gate';
import { closeWork } from './helpers/close-work';
import { b64, claims, gateDef } from './helpers/fixtures';
import { useLocal } from './helpers/local';

// A person: retiring gates and swapping their tests is a person's decision (I-53).
const { run, ci, actors } = useLocal('judge');
const admin = actors.admin;
let catalog: () => { name: string }[];
let fetchApp: (req: Request) => Promise<Response>;
beforeAll(async () => {
	({ catalog } = await import('../api/ops'));
	const { app } = await import('../api/index');
	fetchApp = async (req) => app.fetch(req);
});
// Each call stands for its own run: the judge pins a plan per run (I-76).
let runs = 0;
const pr = (n: number, sha: string) => claims.pr(n, sha, { runId: `r${++runs}` });
const main = (sha: string) => claims.main(sha, { runId: `r${++runs}` });
const MEASURED = 'measured';
const sha = (c: string) => c.repeat(40);

test('a PR run is planned, measured and judged; main tightens the ratchet', async () => {
	const intent = await run('intent.create', { title: 'Light board' });
	await run('intent.update', { intent: intent.id, pr_number: 61 });
	const metric = await activeGate(
		admin,
		gateDef('gates/board-cost.ts', {
			title: 'Board stays light',
			runner: 'metric',
			rule: '<= 1000',
			tolerance: 0.05,
			strength: MEASURED,
			source: { base64: b64('console.log(900)') }
		})
	);
	await run('intent.require', { intent: intent.id, gate: metric.id });
	await activeGate(
		admin,
		gateDef('gates/other.test.ts', {
			title: 'Not for this intent',
			source: { base64: b64('other') }
		})
	);

	const plan = await ci('gate.plan', {}, pr(61, sha('a')));
	expect(plan.intent).toMatch(/^I-\d+$/);
	expect(plan.gates.map((g: { gate_id: string }) => g.gate_id)).toEqual([metric.id]);
	const src = await ci('gate.source', { hash: plan.gates[0].source_hash }, pr(61, sha('a')));
	expect(Buffer.from(src.base64, 'base64').toString()).toBe('console.log(900)');
	// On main: only global gates and gates of delivered intents; this intent is still an idea.
	expect((await ci('gate.plan', {}, main(sha('b')))).gates).toHaveLength(0);
	await run('intent.update', {
		intent: intent.id,
		goal: 'Light.\n\n## First principles\nNothing heavy.',
		research: 'Why light.'
	});
	await run('todo.add', { intent: intent.id, title: 'Make it light' });
	await closeWork(intent.id);
	await run('intent.move', { intent: intent.id, state: 'merged' });
	expect(
		(await ci('gate.plan', {}, main(sha('b')))).gates.map((g: { gate_id: string }) => g.gate_id)
	).toEqual([metric.id]);

	// On the PR: 1200 fails, 900 passes; the baseline does not move.
	const fail = await ci(
		'gate.report',
		{ sandboxed: true, gate_id: metric.id, def_hash: metric.def_hash, value: 1200, log: 'too big' },
		pr(61, sha('a'))
	);
	expect([fail.pass, fail.limit, fail.tightened]).toEqual([false, 1000, false]);
	const ok = await ci(
		'gate.report',
		{ sandboxed: true, gate_id: metric.id, def_hash: metric.def_hash, value: 900 },
		pr(61, sha('c'))
	);
	expect([ok.pass, ok.tightened]).toEqual([true, false]);

	// On main: 900 passes and becomes the baseline; then 960 passes (5% slack), 1000 fails.
	const first = await ci(
		'gate.report',
		{ sandboxed: true, gate_id: metric.id, def_hash: metric.def_hash, value: 900 },
		main(sha('d'))
	);
	expect([first.pass, first.tightened]).toEqual([true, true]);
	const slack = await ci(
		'gate.report',
		{ sandboxed: true, gate_id: metric.id, def_hash: metric.def_hash, value: 940 },
		pr(61, sha('e'))
	);
	expect([slack.pass, slack.limit]).toEqual([true, 945]);
	const over = await ci(
		'gate.report',
		{ sandboxed: true, gate_id: metric.id, def_hash: metric.def_hash, value: 950 },
		pr(61, sha('f'))
	);
	expect(over.pass).toBe(false);
	const worse = await ci(
		'gate.report',
		{ sandboxed: true, gate_id: metric.id, def_hash: metric.def_hash, value: 920 },
		main(sha('0'))
	);
	expect([worse.pass, worse.tightened]).toEqual([true, false]);

	const g = await run('gate.get', { id: metric.id });
	expect(g.baselines.map((b: { value: number }) => Number(b.value))).toEqual([900]);
	expect(g.verdicts[0].judge).toBe('judge-v3');

	// I-275: every failing PR verdict is in the intent's trace; passing ones are counted in the run's
	// one record at gate.finish.
	const full = await run('intent.get', { intent: intent.id });
	const measured = full.trace.filter((t: { kind: string }) => t.kind === 'measured');
	expect(measured).toHaveLength(2);
	expect(measured.map((t: { outcome: string }) => t.outcome)).toEqual(['fail', 'fail']);
	// I-50: the commit is named in the record, not stored as an artifact.
	expect(measured[0].artifacts).toEqual([]);
	expect(measured[0].summary).toContain(sha('f'));
});

const versioned = (src: string) =>
	gateDef('gates/v.test.ts', { title: 'Versioned', source: { base64: b64(src) } });

test('stale versions, inactive gates and bad values are rejected, never judged', async () => {
	const v1 = await run('gate.define', versioned('v1'));
	const report = (def_hash: string, value = 1) =>
		ci('gate.report', { sandboxed: true, gate_id: v1.id, def_hash, value }, pr(77, sha('1')));
	await expect(report(v1.def_hash)).rejects.toThrow('rejected: inactive');
	await activeGate(admin, { id: v1.id, ...versioned('v1') });
	const v2 = await activeGate(admin, { id: v1.id, ...versioned('v2') });
	await expect(report(v1.def_hash)).rejects.toThrow('rejected: stale_def');
	expect((await report(v2.def_hash)).pass).toBe(true);
	const g = await run('gate.get', { id: v1.id });
	expect(g.verdicts).toHaveLength(1);
});

test('only CI may call CI ops, and CI ops are not on the MCP', async () => {
	await expect(run('gate.report', {}, admin)).rejects.toThrow('forbidden');
	await expect(ci('intent.list', {}, pr(1, sha('9')))).rejects.toThrow('unknown_op');
	expect(catalog().map((o) => o.name)).not.toContain('gate.report');
	const res = await fetchApp(
		new Request('http://localhost/ci/gate.plan', {
			method: 'POST',
			headers: { authorization: 'Bearer forged' }
		})
	);
	expect(res.status).toBe(401);
});

test('G-4: nothing but the judge writes verdicts or baselines', async () => {
	const out = Bun.spawnSync(['bun', 'gates/verdict-writers.ts']);
	expect(out.stdout.toString().trim()).toBe('0');
});
