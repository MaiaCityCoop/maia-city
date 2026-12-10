// G (I-275) One trace for every flow. The actor engine's steps, people's and agents' checkpoints and
// the judge's verdicts are records of the one trace table, never a second history beside it:
//   - an actor step is a trace record (kind step) about its subject, with its structured fields
//     (actor kind and key, message, from and to state, effects, sent, outcome, error, ms, attempt);
//     the actor_step table is gone;
//   - every record names the message that caused it and the round trip's correlation id: a message a
//     handler sends, and the answer an effect's adapter sends back through the outbox, carry the
//     correlation of the message that started it, so trace.of { correlation } follows the whole trip;
//   - trace.of { subject } answers one subject's timeline, steps and checkpoints together, filterable
//     by kind;
//   - a gate run is one record with its counts on the intent; only a failing verdict is a record of
//     its own, so intent.get stays small with a 270-gate run.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import * as z from 'zod';
import type { CiClaims } from '../api/ci';
import type { Check, Forge } from '../api/forge';
import type { User } from '../api/identity';
import type { OpContext } from '../api/ops/registry';

const admin: User = { id: 'u-trace', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
let ctx: OpContext;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let run: (name: string, input?: object) => Promise<any>;
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
let engine: typeof import('../api/ops/actors');

const posted: Check[] = [];
const recorder: Forge = {
	check: async (c) => {
		posted.push(c);
	},
	pulls: async () => ({})
};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-trace-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	ctx = ops.contextFor(admin);
	sql = (q, p = []) => ctx.db.query(q, p);
	run = (name, input = {}) => ops.runOp(name, input, admin);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
	const { setForge } = await import('../api/forge');
	setForge(recorder);
	engine = await import('../api/ops/actors');
	const { defineActor, registerActor } = await import('../api/actors');
	// A relay: "start" moves to busy and asks the next instance to "pass" it on; "pass" posts a
	// check whose answer comes back as "answered".
	registerActor(
		defineActor({
			kind: 'trace-relay',
			description: 'A test actor of the one-trace gate',
			initial: 'idle',
			data: {},
			states: ['idle', 'busy', 'done'],
			transitions: [
				['idle', 'busy'],
				['busy', 'done']
			],
			messages: {
				start: z.object({ next: z.string() }),
				pass: z.object({ sha: z.string() }),
				answered: z.object({ ok: z.boolean(), effect: z.string() })
			},
			effects: ['github'],
			handle(s, m) {
				switch (m.type) {
					case 'start':
						return {
							state: 'busy',
							send: [{ key: m.payload.next, type: 'pass', payload: { sha: 'f'.repeat(40) } }]
						};
					case 'pass':
						return {
							state: 'busy',
							effects: [
								{
									adapter: 'github',
									write: {
										kind: 'check',
										check: {
											sha: m.payload.sha,
											name: 'trace relay',
											conclusion: 'success',
											title: 'ok',
											summary: ''
										}
									},
									reply: 'answered'
								}
							]
						};
					case 'answered':
						return { state: 'done' };
				}
			}
		})
	);
});
afterAll(() => stop());

const K = 'trace-relay';

test('an actor step is a trace record about its subject; actor_step is gone', async () => {
	const intent = await run('intent.create', { title: 'A subject of steps' });
	await engine.send(ctx, { kind: K, key: intent.id, type: 'start', payload: { next: 'other' } });
	await engine.run(ctx, { budgetMs: 10_000 });

	expect(
		await sql(`SELECT 1 FROM information_schema.tables WHERE table_name = 'actor_step'`)
	).toEqual([]);

	const timeline = await run('trace.of', { subject: `${K}:${intent.id}` });
	const step = timeline.records.find((r: any) => r.kind === 'step');
	expect(step).toMatchObject({
		kind: 'step',
		subject: `${K}:${intent.id}`,
		outcome: 'ok',
		data: { kind: K, key: intent.id, type: 'start', from: 'idle', to: 'busy', attempt: 1 }
	});
	expect(typeof step.data.ms).toBe('number');
	expect(step.data.sent).toEqual([
		expect.objectContaining({ kind: K, key: 'other', type: 'pass' })
	]);
	expect(step.cause).toBeString();
	expect(step.correlation).toBeString();

	// Its subject is an intent: the step is in the intent's own trace, beside the checkpoints.
	await run('trace.append', { intent: intent.id, kind: 'note', title: 'A checkpoint' });
	const got = await run('intent.get', { intent: intent.id });
	expect(got.trace.map((t: any) => t.kind)).toEqual(expect.arrayContaining(['step', 'note']));
	const both = await run('trace.of', { subject: `intent:${intent.id}` });
	expect(both.records.map((r: any) => r.kind)).toEqual(expect.arrayContaining(['step', 'note']));
	const only = await run('trace.of', { subject: `intent:${intent.id}`, kinds: ['step'] });
	expect(only.records.every((r: any) => r.kind === 'step')).toBe(true);

	// actor.get reads its steps from the one trace.
	const a = await run('actor.get', { kind: K, key: intent.id });
	expect(a.steps.map((s: any) => [s.from, s.to, s.type, s.outcome])).toEqual([
		['idle', 'busy', 'start', 'ok']
	]);
});

test('a round trip is followed by its correlation id, each record naming its cause', async () => {
	posted.length = 0;
	await engine.send(ctx, { kind: K, key: 'r1', type: 'start', payload: { next: 'r2' } });
	await engine.run(ctx, { budgetMs: 10_000 });
	// The outbox sent the check; its answer comes back to r2 as a message, handled next pass.
	await engine.run(ctx, { budgetMs: 10_000 });
	expect(posted.map((c) => c.name)).toEqual(['trace relay']);

	const first = (await run('trace.of', { subject: `${K}:r1` })).records[0];
	const trip = await run('trace.of', { correlation: first.correlation });
	expect(trip.records.map((r: any) => [r.subject, r.data.type])).toEqual([
		[`${K}:r1`, 'start'],
		[`${K}:r2`, 'pass'],
		[`${K}:r2`, 'answered']
	]);
	// Each step's message was caused by the message of the step before it.
	const [start, pass, answered] = trip.records;
	expect(pass.data.caused_by).toBe(start.cause);
	expect(answered.data.caused_by).toBe(pass.cause);
	expect(start.data.caused_by).toBeNull();
	// The root message is the correlation.
	expect(start.cause).toBe(start.correlation);
});

test('a gate run is one record on its intent; only failing verdicts are records of their own', async () => {
	const { activeGate } = await import('../test/helpers/active-gate');
	const intent = await run('intent.create', { title: 'Judged by many gates' });
	await run('intent.update', { intent: intent.id, pr_number: 7275 });
	const gates = [];
	for (let n = 0; n < 30; n++)
		gates.push(
			await activeGate(admin, {
				title: `Holds ${n}`,
				runner: 'test',
				spec: { path: `gates/holds-${n}.test.ts` },
				scope: 'global',
				rule: '== 1',
				strength: 'tested',
				source: { base64: Buffer.from(`// holds ${n}`).toString('base64') }
			})
		);
	const sha = 'a'.repeat(40);
	const claims: CiClaims = {
		sha,
		ref: 'refs/pull/7275/merge',
		pr: 7275,
		event: 'pull_request',
		runId: 'trace-run'
	};
	const before = (await run('intent.get', { intent: intent.id })).trace.length;
	await ci('gate.plan', {}, claims);
	await ci(
		'gate.reports',
		{
			reports: gates.map((g, n) => ({
				sandboxed: true,
				gate_id: g.id,
				def_hash: g.def_hash,
				value: n < 2 ? 0 : 1
			}))
		},
		claims
	);
	await ci('gate.finish', { head_sha: 'b'.repeat(40) }, claims);

	const trace = (await run('intent.get', { intent: intent.id })).trace;
	const added = trace.slice(0, trace.length - before);
	const measured = added.filter((t: any) => t.kind === 'measured');
	// Two failing verdicts and one run record, not 30 records.
	expect(measured).toHaveLength(3);
	const runRecord = measured.find((t: any) => t.data?.planned !== undefined);
	expect(runRecord).toMatchObject({ outcome: 'fail', data: { run: 'trace-run', sha } });
	expect(runRecord.data.failed).toHaveLength(2);
	expect(runRecord.data.passed).toBeGreaterThanOrEqual(28);
	const failing = measured.filter((t: any) => t.data?.gate);
	expect(failing.map((t: any) => t.outcome)).toEqual(['fail', 'fail']);
	expect(failing.map((t: any) => t.data.gate).sort()).toEqual([...runRecord.data.failed].sort());
});
