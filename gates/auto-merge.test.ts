// G (I-56) Green PRs merge themselves. When a PR from this repository into main has run CI, a
// workflow turns on squash auto-merge with the App token, so it lands once its required checks
// pass, with no chat session. v2: it follows CI's runs (workflow_run), because GitHub refuses
// pull_request_target on public repositories by default (startup_failure). It runs main's
// workflow and never checks out or runs the PR; drafts and other bases are left alone.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

type Step = {
	uses?: string;
	run?: string;
	with?: Record<string, unknown>;
	env?: Record<string, unknown>;
};
const wf = Bun.YAML.parse(readFileSync('.github/workflows/auto-merge.yml', 'utf8')) as {
	on: Record<string, { workflows?: string[]; types?: string[] }>;
	jobs: Record<string, { if?: string; steps: Step[] }>;
};
const jobs = Object.values(wf.jobs);
const steps = jobs.flatMap((j) => j.steps);
const run = steps.map((s) => s.run ?? '').join('\n');

test("it follows CI's completed runs, not pull_request_target", () => {
	expect(Object.keys(wf.on)).toEqual(['workflow_run']);
	expect(wf.on.workflow_run.workflows).toEqual(['CI']);
	expect(wf.on.workflow_run.types).toEqual(['completed']);
});

test('only PR runs from this repository', () => {
	for (const j of jobs) {
		expect(j.if ?? '').toContain("github.event.workflow_run.event == 'pull_request'");
		expect(j.if ?? '').toContain(
			'github.event.workflow_run.head_repository.full_name == github.repository'
		);
	}
});

test('only PRs into main, never drafts', () => {
	expect(run).toContain('baseRefName');
	expect(run).toContain('isDraft');
	expect(run).toMatch(/main/);
});

test('it never checks out or runs the PR', () => {
	expect(steps.some((s) => s.uses?.startsWith('actions/checkout'))).toBe(false);
	expect(steps.some((s) => /bun|npm|node /.test(s.run ?? ''))).toBe(false);
});

test('it turns on squash auto-merge with the App token', () => {
	expect(steps.some((s) => s.uses?.startsWith('actions/create-github-app-token@'))).toBe(true);
	expect(run).toMatch(/gh pr merge .*--auto/);
	expect(run).toContain('--squash');
});
