// (I-22) The GitHub App's token never reaches gate code: the job that measures gates sees
// no secret, and the token is minted only in a later job on main that runs nothing but the
// revert script from main. Every job that runs the gate runner is held to this (I-53).
// v3 (I-321): the gate runner mints no token at all: live opens the revert through its outbox.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

type Step = {
	uses?: string;
	run?: string;
	with?: Record<string, unknown>;
	env?: Record<string, unknown>;
};
type Job = { needs?: string | string[]; if?: string; steps: Step[]; env?: Record<string, unknown> };
const wf = Bun.YAML.parse(readFileSync('.github/workflows/gate-runner.yml', 'utf8')) as {
	jobs: Record<string, Job>;
};
const jobs = Object.entries(wf.jobs);
const text = (j: Job) => JSON.stringify(j);

// v2 (I-53): on a PR the runner plans, measures and reports in separate jobs, so every job that
// runs the runner is held to it, not exactly one.
test('no job that runs gates has a secret in it', () => {
	const measuring = jobs.filter(([, j]) => j.steps.some((s) => s.run?.includes('gate-runner.ts')));
	expect(measuring.length).toBeGreaterThan(0);
	for (const [, j] of measuring) {
		expect(text(j)).not.toContain('secrets.');
		expect(text(j)).not.toContain('create-github-app-token');
	}
});

test("the gate runner mints no App token: the revert is live's (I-321)", () => {
	const minting = jobs.filter(([, j]) =>
		j.steps.some((s) => s.uses?.startsWith('actions/create-github-app-token@'))
	);
	expect(minting).toEqual([]);
	expect(text({ steps: jobs.flatMap(([, j]) => j.steps) })).not.toMatch(/revert-pr\.ts|guilty_/);
});

test('the caller hands the App secrets to the runner', () => {
	const caller = Bun.YAML.parse(readFileSync('.github/workflows/gates.yml', 'utf8')) as {
		jobs: Record<string, { uses?: string; secrets?: unknown }>;
	};
	expect(caller.jobs.gates.secrets).toBe('inherit');
});
