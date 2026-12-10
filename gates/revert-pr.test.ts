// (I-22) A red main heals itself: the guilty commit is reverted on its own branch and a PR is
// opened that merges itself, so the revert lands once its required checks pass.
// v2 (I-202): the branch is named by the commit (revert/pr-N), never by the intent.
// v3 (I-321): live makes the revert with GitHub's git data API and opens the PR as the App
// (api/forge-revert.ts); auto-merge is switched on by the PR's opened event, as for every ready
// PR into main from this repository (I-251, G-295). Run against a GitHub in memory.
import { expect, test } from 'bun:test';
import { fakeGithub } from '../test/helpers/fake-github';

// api/config.ts needs the deployment's address at import; these name no real host.
process.env.NEON_BRANCH_ID ??= 'br-gate';
process.env.NEON_FUNCTION_HOST_SUFFIX ??= '.revert-gate.invalid';
const { revertPr } = await import('../api/forge-revert');

/** main: Start, #101 (breaks: adds `broken`), #102 (changes b.txt). */
function repo(subject = 'Break it (#101)') {
	const gh = fakeGithub();
	const start = gh.commit('Start', { 'a.txt': '0', 'b.txt': '0' }, []);
	const bad = gh.commit(subject, { 'a.txt': '0', 'b.txt': '0', broken: '1' }, [start]);
	const head = gh.commit('Other work (#102)', { 'a.txt': '0', 'b.txt': '1', broken: '1' }, [bad]);
	gh.push('main', head);
	return { gh, bad, head };
}

const red = (sha: string, intent: string | null = 'I-7') => ({
	sha,
	pr: 101,
	intent,
	gates: ['G-4']
});

test('reverts the guilty commit on revert/pr-N and opens a PR into main', async () => {
	const { gh, bad, head } = repo();
	expect(await revertPr(gh.call, gh.repo, red(bad))).toEqual({ pr: 401 });
	const tip = gh.refs.get('refs/heads/revert/pr-101')!;
	expect(gh.commits.get(tip)!.parents).toEqual([head]);
	expect(gh.files(tip)).toEqual({ 'a.txt': '0', 'b.txt': '1' });
	expect(gh.commits.get(tip)!.message).toContain(`This reverts commit ${bad}`);
	const [pr] = gh.pulls;
	expect(pr).toMatchObject({
		head: 'revert/pr-101',
		base: 'main',
		title: 'Revert "Break it (#101)"'
	});
	for (const part of ['G-4', 'I-7', bad]) expect(pr!.body).toContain(part);
});

test('without an intent the branch is still named after the PR', async () => {
	const { gh, bad } = repo();
	await revertPr(gh.call, gh.repo, red(bad, null));
	expect(gh.pulls.map((p) => p.head)).toEqual(['revert/pr-101']);
});

test('never reverts a revert, twice, over an open revert branch, or with conflicts', async () => {
	const open = repo();
	open.gh.push('revert/pr-101', open.head);
	expect(await revertPr(open.gh.call, open.gh.repo, red(open.bad))).toEqual({
		skipped: 'branch_exists'
	});
	const twice = repo('Revert "Break it (#101)" (#103)');
	expect(await revertPr(twice.gh.call, twice.gh.repo, red(twice.bad, null))).toEqual({
		skipped: 'revert_of_revert'
	});

	// Already reverted on main: a later red run does not open a second revert.
	const done = repo();
	const back = done.gh.commit(
		`Revert "Break it (#101)" (#103)\n\nThis reverts commit ${done.bad}.`,
		{ 'a.txt': '0', 'b.txt': '1' },
		[done.head]
	);
	done.gh.push('main', back);
	expect(await revertPr(done.gh.call, done.gh.repo, red(done.bad))).toEqual({
		skipped: 'already_reverted'
	});

	// A later commit rewrote the guilty change: the revert conflicts and is left to a person.
	const c = repo();
	const edit = c.gh.commit('Edit broken (#104)', { 'a.txt': '0', 'b.txt': '1', broken: '2' }, [
		c.head
	]);
	c.gh.push('main', edit);
	expect(await revertPr(c.gh.call, c.gh.repo, red(c.bad))).toEqual({ skipped: 'conflict' });
	expect(c.gh.refs.has('refs/heads/revert/pr-101')).toBe(false);
	expect([...open.gh.pulls, ...twice.gh.pulls, ...done.gh.pulls, ...c.gh.pulls]).toEqual([]);
});
