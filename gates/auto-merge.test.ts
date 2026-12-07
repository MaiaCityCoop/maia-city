// G (I-56) Green PRs merge themselves. When a PR from this repository opens or leaves draft, a
// workflow turns on squash auto-merge with the App token, so it lands once its required checks
// pass, with no chat session. It runs main's workflow (pull_request_target), never the PR's code.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

type Step = {
	uses?: string;
	run?: string;
	with?: Record<string, unknown>;
	env?: Record<string, unknown>;
};
const wf = Bun.YAML.parse(readFileSync('.github/workflows/auto-merge.yml', 'utf8')) as {
	on: Record<string, { types?: string[]; branches?: string[] }>;
	jobs: Record<string, { if?: string; steps: Step[] }>;
};
const jobs = Object.values(wf.jobs);
const steps = jobs.flatMap((j) => j.steps);

test("it runs main's workflow for PRs into main as they open or leave draft", () => {
	expect(Object.keys(wf.on)).toEqual(['pull_request_target']);
	expect(wf.on.pull_request_target.branches).toEqual(['main']);
	expect(wf.on.pull_request_target.types).toEqual(
		expect.arrayContaining(['opened', 'reopened', 'ready_for_review'])
	);
});

test('only PRs from this repository, not drafts', () => {
	for (const j of jobs) {
		expect(j.if ?? '').toContain(
			'github.event.pull_request.head.repo.full_name == github.repository'
		);
		expect(j.if ?? '').toContain('!github.event.pull_request.draft');
	}
});

test('it never checks out or runs the PR', () => {
	expect(steps.some((s) => s.uses?.startsWith('actions/checkout'))).toBe(false);
	expect(steps.some((s) => /bun|npm|node /.test(s.run ?? ''))).toBe(false);
});

test('it turns on squash auto-merge with the App token', () => {
	expect(steps.some((s) => s.uses?.startsWith('actions/create-github-app-token@'))).toBe(true);
	const run = steps.map((s) => s.run ?? '').join('\n');
	expect(run).toMatch(/gh pr merge .*--auto/);
	expect(run).toContain('--squash');
});
