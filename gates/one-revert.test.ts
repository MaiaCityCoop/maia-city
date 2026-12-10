// G (I-202) One revert per red commit, never two. Seen 2026-12-09: main's run and next's run both
// blamed #453 (I-184); main's knew the intent and opened revert/I-184 (#461), next's did not and
// opened revert/pr-453 (#462) 20 s later. The revert branch is named by the commit's PR alone, so
// both find the same branch, and one that loses the race to make it skips instead of failing.
// v2 (I-321): live makes the revert (api/forge-revert.ts) from one outbox write per commit,
// whatever intent each run knew; a second write for a commit already reverted finds the branch.
import { expect, test } from 'bun:test';
import type { PrCall } from '../api/forge-pr';
import { redMain } from '../test/helpers/fake-github';

// api/config.ts needs the deployment's address at import; these name no real host.
process.env.NEON_BRANCH_ID ??= 'br-gate';
process.env.NEON_FUNCTION_HOST_SUFFIX ??= '.revert-gate.invalid';
const { revertBranch, revertPr } = await import('../api/forge-revert');
const { github } = await import('../api/outbox/github');

test("main's run and next's run open one revert for the same commit", async () => {
	const { gh, guilty } = redMain();
	const first = await revertPr(gh.call, gh.repo, {
		sha: guilty,
		pr: 453,
		intent: 'I-7',
		gates: ['G-1']
	});
	const second = await revertPr(gh.call, gh.repo, {
		sha: guilty,
		pr: 453,
		intent: null,
		gates: ['smoke']
	});
	expect(first).toEqual({ pr: 401 });
	expect(second).toEqual({ skipped: 'branch_exists' });
	expect(gh.pulls.map((p) => p.head)).toEqual(['revert/pr-453']);
});

test('both runs make one outbox write: the key is the commit, not the intent or the gates', () => {
	const sha = 'abcdef0123456789abcdef0123456789abcdef01';
	const key = github.kinds.revert.key;
	expect(key({ kind: 'revert', sha, pr: 453, intent: 'I-7', gates: ['G-1'] })).toBe(
		key({ kind: 'revert', sha, pr: 453, intent: null, gates: ['smoke'] })
	);
	expect(revertBranch(453)).toBe('revert/pr-453');
});

test('a run that loses the race to make the branch skips, it does not fail', async () => {
	const { gh, guilty, later } = redMain();
	// The other run makes the branch between this one's check and its own ref.
	const racing: PrCall = async (method, path, body) => {
		if (method === 'POST' && path.endsWith('/git/refs')) gh.push('revert/pr-453', later);
		return gh.call(method, path, body);
	};
	const r = await revertPr(racing, gh.repo, {
		sha: guilty,
		pr: 453,
		intent: 'I-7',
		gates: ['G-1']
	});
	expect(r).toEqual({ skipped: 'branch_exists' });
	expect(gh.pulls).toEqual([]);
});
