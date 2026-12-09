// G (I-202) The gate runner opens one revert per red commit, never two. Seen 2026-12-09: main's
// run and next's run both blamed #453 (I-184); main's knew the intent and opened revert/I-184
// (#461), next's did not and opened revert/pr-453 (#462) 20 s later. The revert branch is now named
// by the commit alone, so both runs find the same branch, and a run that loses the race to push it
// skips instead of failing.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tools } from '../scripts/gh';
import { openRevert, revertBranch, type Forge } from '../scripts/revert';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function repo() {
	const dir = mkdtempSync(join(tmpdir(), 'maia-one-revert-'));
	dirs.push(dir);
	const git = tools(dir).must;
	git(['git', 'init', '-q', '-b', 'main']);
	git(['git', 'config', 'user.email', 'gate@maia.city']);
	git(['git', 'config', 'user.name', 'gate']);
	writeFileSync(join(dir, 'a.txt'), 'one\n');
	git(['git', 'add', '.']);
	git(['git', 'commit', '-qm', 'Base']);
	writeFileSync(join(dir, 'a.txt'), 'two\n');
	git(['git', 'commit', '-qam', 'Breaks main (I-7) (#453)']);
	return { dir, sha: git(['git', 'rev-parse', 'HEAD']) };
}

/** A forge shared by both runs: one remote, its branches and the PRs opened. */
function remote(o: { raceOnPush?: boolean } = {}) {
	const branches = new Set<string>();
	const opened: string[] = [];
	const forge: Forge = {
		branchExists: async (b) => branches.has(b),
		push: async (b) => {
			if (o.raceOnPush) branches.add(b); // the other run pushed it a moment earlier
			if (branches.has(b) && o.raceOnPush) throw new Error('rejected: non-fast-forward');
			branches.add(b);
		},
		openPr: async (p) => (opened.push(p.branch), 400 + opened.length),
		autoMerge: async () => {}
	};
	return { forge, opened };
}

test("main's run and next's run open one revert for the same commit", async () => {
	const { dir, sha } = repo();
	const { forge, opened } = remote();
	const guilty = { sha, subject: 'Breaks main (I-7) (#453)', pr: 453 };
	const base = tools(dir).must(['git', 'rev-parse', 'HEAD']);
	// Main's run knows the intent; next's run does not.
	const first = await openRevert({ dir, base, guilty, intent: 'I-7', gates: ['G-1'], forge });
	const second = await openRevert({ dir, base, guilty, intent: null, gates: ['G-1'], forge });
	expect(first).toEqual({ pr: 401 });
	expect(second).toEqual({ skipped: 'branch_exists' });
	expect(opened).toEqual(['revert/pr-453']);
});

test('the branch is named by the commit only: its PR, else its sha', () => {
	const sha = 'abcdef0123456789abcdef0123456789abcdef01';
	expect(revertBranch({ sha, subject: 's', pr: 453 })).toBe('revert/pr-453');
	expect(revertBranch({ sha, subject: 's', pr: null })).toBe('revert/abcdef012345');
});

test('a run that loses the race to push the branch skips, it does not fail', async () => {
	const { dir, sha } = repo();
	const { forge, opened } = remote({ raceOnPush: true });
	const base = tools(dir).must(['git', 'rev-parse', 'HEAD']);
	const r = await openRevert({
		dir,
		base,
		guilty: { sha, subject: 'Breaks main (I-7) (#453)', pr: 453 },
		intent: 'I-7',
		gates: ['G-1'],
		forge
	});
	expect(r).toEqual({ skipped: 'branch_exists' });
	expect(opened).toEqual([]);
});
