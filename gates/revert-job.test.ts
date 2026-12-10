// I-90: the revert works. scripts/revert-pr.ts called a must() that did not exist, so the I-22 job
// threw on every red main and no revert PR was ever opened. v2 (I-202): the branch is named by
// the commit (revert/pr-N), never by the intent. v3 (I-321): the revert is live's, not a workflow
// job's: state.red and state.red_train send one outbox write per blamed commit, and its delivery
// (api/forge-revert.ts) makes the revert commit with GitHub's git data API and opens the PR as the
// App. Run here end to end against a GitHub in memory; auto-merge is the PR's opened event (I-251).
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { redMain } from '../test/helpers/fake-github';

// api/config.ts needs the deployment's address at import; these name no real host.
process.env.NEON_BRANCH_ID ??= 'br-gate';
process.env.NEON_FUNCTION_HOST_SUFFIX ??= '.revert-gate.invalid';
const { revertPr } = await import('../api/forge-revert');
const { github } = await import('../api/outbox/github');

test('a red main gets its revert PR: main undone at the guilty commit, nothing else', async () => {
	const { gh, guilty, later } = redMain();
	const r = await revertPr(gh.call, gh.repo, {
		sha: guilty,
		pr: 453,
		intent: 'I-7',
		gates: ['G-1']
	});
	expect(r).toEqual({ pr: 401 });
	const head = gh.refs.get('refs/heads/revert/pr-453')!;
	// One commit on main's head: the guilty change undone, the later change kept.
	expect(gh.commits.get(head)!.parents).toEqual([later]);
	expect(gh.files(head)).toEqual({ 'a.txt': 'one\n', 'b.txt': 'b2\n' });
	expect(gh.commits.get(head)!.message).toBe(
		`Revert "Breaks main (I-7) (#453)"\n\nThis reverts commit ${guilty}.`
	);
	expect(gh.pulls).toEqual([
		expect.objectContaining({
			head: 'revert/pr-453',
			base: 'main',
			title: 'Revert "Breaks main (I-7) (#453)"'
		})
	]);
	expect(gh.pulls[0]!.body).toContain('I-7 is back in working');
	expect(gh.refs.get('refs/heads/main')).toBe(later);
});

test('a revert that conflicts with main opens nothing and leaves no branch', async () => {
	const { gh, guilty, later } = redMain();
	const fix = gh.commit('Builds on it (#455)', { 'a.txt': 'three\n', 'b.txt': 'b2\n' }, [later]);
	gh.push('main', fix);
	const r = await revertPr(gh.call, gh.repo, {
		sha: guilty,
		pr: 453,
		intent: null,
		gates: ['G-1']
	});
	expect(r).toEqual({ skipped: 'conflict' });
	expect(gh.refs.has('refs/heads/revert/pr-453')).toBe(false);
	expect(gh.pulls).toEqual([]);
});

test('a revert of a revert and a commit already reverted are left to a person', async () => {
	const twice = redMain('Revert "Breaks main (#453)" (#460)');
	expect(
		await revertPr(twice.gh.call, twice.gh.repo, {
			sha: twice.guilty,
			pr: 460,
			intent: null,
			gates: ['G-1']
		})
	).toEqual({ skipped: 'revert_of_revert' });
	const { gh, guilty, later } = redMain();
	const done = gh.commit(
		`Revert by hand (#470)\n\nThis reverts commit ${guilty}.`,
		{ 'a.txt': 'one\n', 'b.txt': 'b2\n' },
		[later]
	);
	gh.push('main', done);
	expect(
		await revertPr(gh.call, gh.repo, { sha: guilty, pr: 453, intent: null, gates: ['G-1'] })
	).toEqual({
		skipped: 'already_reverted'
	});
	expect([...twice.gh.pulls, ...gh.pulls]).toEqual([]);
});

test("live sends it: the gate runner's red calls hand the commit to the outbox, no job reverts", () => {
	const ci = readFileSync('api/ops/ci.ts', 'utf8');
	expect(ci).toMatch(/kind: 'revert'/);
	expect((ci.match(/await blamed\(ctx, pr, sha, /g) ?? []).length).toBe(2);
	expect(
		github.kinds.revert.key({ kind: 'revert', sha: 'a'.repeat(40), pr: 1, intent: null, gates: [] })
	).toBe(`revert:${'a'.repeat(40)}`);
	const runner = readFileSync('.github/workflows/gate-runner.yml', 'utf8');
	expect(runner).not.toMatch(/^\s+revert:\s*$/m);
	expect(readFileSync('scripts/gate-runner.ts', 'utf8')).not.toMatch(/GITHUB_OUTPUT|guilty_/);
});
