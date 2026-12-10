// G (I-397) The judge refuses a gate report that did not run in the sandbox. Slice 5 of I-380: main's
// runner tells the judge with every report whether it measured in the sandbox (I-306); a report
// that does not say sandboxed: true is refused, and the refusal is recorded (measurement rejected,
// reason unsandboxed), so no verdict stands on a run that could have touched its own gate.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { activeGate } from '../test/helpers/active-gate';

let runCiOp: (name: string, input: unknown, ci: any) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let stop = async () => {};
const admin = { id: 'u-admin', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-sandboxed-${process.pid}`
	});
	stop = local.stop;
	({ runCiOp } = await import('../api/ops'));
	const { getAdapters } = await import('../api/adapters');
	sql = (q, p = []) => getAdapters().db.query(q, p);
});
afterAll(() => stop());

const pr = (sha: string) => ({
	sha,
	ref: 'refs/pull/397/merge',
	pr: 397,
	event: 'pull_request',
	runId: `r-${sha.slice(0, 4)}`
});
const b64 = (s: string) => Buffer.from(s).toString('base64');

async function probe(title: string) {
	return activeGate(admin, {
		title,
		runner: 'metric',
		scope: 'global',
		spec: { path: `gates/${title.replace(/\W/g, '-')}.ts` },
		rule: '== 0',
		strength: 'measured',
		source: { base64: b64(title) }
	});
}

const rejections = async (gate: string) =>
	(
		await sql(
			`SELECT status, reason FROM measurement WHERE gate_id = $1 AND status = 'rejected' ORDER BY seq`,
			[gate]
		)
	).map((m) => `${m.status} ${m.reason}`);
const verdicts = async (gate: string) =>
	(await sql('SELECT 1 FROM verdict WHERE gate_id = $1', [gate])).length;

test('a report that does not say it ran in the sandbox is refused and recorded as such', async () => {
	const g = await probe('Sandbox probe one');
	const base = { gate_id: g.id, def_hash: g.def_hash, value: 0 };
	await expect(runCiOp('gate.report', base, pr('1'.repeat(40)))).rejects.toThrow(
		'rejected: unsandboxed'
	);
	await expect(
		runCiOp('gate.report', { ...base, sandboxed: false }, pr('2'.repeat(40)))
	).rejects.toThrow('rejected: unsandboxed');
	expect(await rejections(g.id)).toEqual(['rejected unsandboxed', 'rejected unsandboxed']);
	expect(await verdicts(g.id)).toBe(0);

	// The same report from the sandbox is judged.
	const v = await runCiOp('gate.report', { ...base, sandboxed: true }, pr('3'.repeat(40)));
	expect(v.pass).toBe(true);
	expect(await verdicts(g.id)).toBe(1);
});

test('in a batch, each unsandboxed report is refused on its own and the others are judged', async () => {
	const a = await probe('Sandbox probe two');
	const b = await probe('Sandbox probe three');
	const { results } = await runCiOp(
		'gate.reports',
		{
			reports: [
				{ gate_id: a.id, def_hash: a.def_hash, value: 0, sandboxed: true },
				{ gate_id: b.id, def_hash: b.def_hash, value: 0 }
			]
		},
		pr('4'.repeat(40))
	);
	expect(results[0].verdict.pass).toBe(true);
	expect(results[1]).toEqual({ gate_id: b.id, error: 'rejected: unsandboxed' });
	expect(await rejections(b.id)).toEqual(['rejected unsandboxed']);
	expect(await verdicts(b.id)).toBe(0);
});
