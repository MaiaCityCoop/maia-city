// I-67: each pipeline stage's wall time is a gate that only gets faster. The push job reports how
// long its stage took (main: measure and report; next: deploy, smoke check and gates; live: deploy
// and advance); the stage comes from the CI token, never from the input. A duration is noisy, so
// the judge holds the median of the stage's last five times to the limit (the rule, tightened by
// the baseline plus the gate's tolerance), and the baseline moves only when that median improves.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import type { CiClaims } from '../api/ci';
import { activeGate } from '../test/helpers/active-gate';
import { b64, claims, gateDef } from '../test/helpers/fixtures';
import { actors, useLocal } from '../test/helpers/local';

const agent = actors.agent;
const MEASURED = 'measured';

const { run, ci } = useLocal('durations', { as: agent });

let n = 0;
const push = (branch: 'main' | 'next' | 'live'): CiClaims => {
	const sha = (++n).toString(16).padStart(40, '0');
	return claims.main(sha, { branch, runId: `r${n}` });
};

async function durationGate(stage: string, rule = '<= 300', tolerance = 0.2) {
	const g = await activeGate(
		// I-396: a person defines these: their 0.2 slack is above an agent's cap.
		actors.admin,
		// A duration is measured, not tested.
		gateDef(`stage/${stage}`, {
			title: `${stage} stage is fast`,
			runner: 'duration',
			strength: MEASURED,
			scope: 'global',
			rule,
			tolerance,
			source: { base64: b64(`Wall time of the ${stage} stage, in seconds.`) }
		})
	);
	return g.id as string;
}

const report = async (branch: 'main' | 'next' | 'live', seconds: number) =>
	(await ci('stage.report', { seconds }, push(branch))) as {
		stage: string;
		verdicts: { gate: string; value: number; limit: number; pass: boolean; tightened: boolean }[];
	};

test('a stage is judged by the median of its last five times; one slow run does not fail it', async () => {
	const id = await durationGate('main');
	const values: number[] = [];
	for (const s of [100, 110, 90, 120, 100])
		values.push((await report('main', s)).verdicts[0]!.value);
	expect(values).toEqual([100, 105, 100, 105, 100]);
	const g = await run('gate.get', { id });
	expect(Number(g.baseline)).toBe(100);

	// One spike: the median of [110, 90, 120, 100, 500] is 110, under 100 * 1.2.
	const spike = (await report('main', 500)).verdicts[0]!;
	expect([spike.value, spike.limit, spike.pass]).toEqual([110, 120, true]);
	// A lasting slowdown fails once the median passes the limit.
	let last = spike;
	for (let i = 0; i < 3; i++) last = (await report('main', 200)).verdicts[0]!;
	expect([last.value, last.pass]).toEqual([200, false]);
	// And it never loosens the baseline.
	expect(Number((await run('gate.get', { id })).baseline)).toBe(100);
});

test('the stage comes from the token; PRs report none; each stage has its own gates', async () => {
	const nextGate = await durationGate('next');
	const r = await report('next', 240);
	expect(r.stage).toBe('next');
	expect(r.verdicts.map((v) => v.gate)).toEqual([
		`G-${(await run('gate.get', { id: nextGate })).seq}`
	]);
	expect((await report('live', 60)).verdicts).toEqual([]);
	await expect(
		ci('stage.report', { seconds: 10 }, claims.pr(9, 'f'.repeat(40), { runId: 'p' }))
	).rejects.toThrow('push_only');
	await expect(ci('stage.report', { seconds: -1 }, push('main'))).rejects.toThrow();
});

test('a duration gate is never handed to a runner to execute, and must get faster', async () => {
	const plan = await ci('gate.plan', {}, push('main'));
	expect(plan.gates.some((g: { runner: string }) => g.runner === 'duration')).toBe(false);
	// A duration gate names its stage and only bounds time from above.
	await expect(durationGate('deploy')).rejects.toThrow();
	await expect(durationGate('main', '>= 10')).rejects.toThrow();
});

test('the push job reports its stage time from its own start', () => {
	const runner = readFileSync(new URL('../scripts/gate-runner.ts', import.meta.url), 'utf8');
	expect(runner).toMatch(/'stage\.report'/);
	expect(runner).toMatch(/STAGE_STARTED/);
	const wf = readFileSync(new URL('../.github/workflows/gate-runner.yml', import.meta.url), 'utf8');
	expect(wf).toMatch(/STAGE_STARTED=\$\(date \+%s\)/);
});
