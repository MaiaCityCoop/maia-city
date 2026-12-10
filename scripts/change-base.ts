// I-297: the one way a gate asks "what did this change make?". A change answers for itself only
// (I-240): it is compared with the main commit it was made on, never with wherever main has moved
// to meanwhile. That commit is:
//  - with main's history here (a local branch, a push run): the merge base of main and HEAD;
//  - on a PR's merge ref, checked out shallow in CI with no main: the merge commit's first parent,
//    the same commit I-240's judge pins as the PR's base (GitHub's parents[0]);
//  - otherwise main fetched here, then its merge base with HEAD.
// The commit is fetched when this checkout does not hold it, so a diff against it works.
import { spawnSync } from 'node:child_process';

const git = (cwd: string, ...args: string[]) => {
	const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
	return { ok: r.status === 0, out: (r.stdout ?? '').trim() };
};

const has = (cwd: string, sha: string) => git(cwd, 'cat-file', '-e', `${sha}^{commit}`).ok;

/** HEAD's parents as its commit object names them (readable in a shallow checkout too). */
const parents = (cwd: string) =>
	git(cwd, 'cat-file', '-p', 'HEAD')
		.out.split('\n')
		.filter((l) => l.startsWith('parent '))
		.map((l) => l.slice('parent '.length));

const mergeBase = (cwd: string, ref: string) => {
	const r = git(cwd, 'merge-base', ref, 'HEAD');
	return r.ok && r.out ? r.out : null;
};

/** The commit this checkout's change is measured from; throws when it cannot be found. */
export function changeBase(cwd = '.'): string {
	for (const ref of ['origin/main', 'main']) {
		if (!git(cwd, 'rev-parse', '-q', '--verify', `${ref}^{commit}`).ok) continue;
		const base = mergeBase(cwd, ref);
		if (base) return base;
	}
	const [first, second] = parents(cwd);
	if (first && second) {
		if (!has(cwd, first)) git(cwd, 'fetch', '-q', '--no-tags', '--depth=1', 'origin', first);
		if (has(cwd, first)) return first;
	}
	if (git(cwd, 'fetch', '-q', '--no-tags', 'origin', 'main').ok) {
		const base = mergeBase(cwd, 'FETCH_HEAD');
		if (base) return base;
	}
	throw new Error('no base to measure this change from: main is not reachable from HEAD here');
}

const FULL_SHA = /^[0-9a-f]{40}$/;

/** The commit whose message names the change: a PR's own head on a merge ref, else HEAD. */
function tipOf(cwd: string, base: string): string {
	const [first, second] = parents(cwd);
	if (first !== base || !second) return 'HEAD';
	if (!has(cwd, second)) git(cwd, 'fetch', '-q', '--no-tags', '--depth=1', 'origin', second);
	return has(cwd, second) ? second : 'HEAD';
}

/** Whether `sha` is in `base`'s history, deepening a shallow checkout when it must. */
function inHistory(cwd: string, sha: string, base: string): boolean {
	const ancestor = () => git(cwd, 'merge-base', '--is-ancestor', sha, base).ok;
	if (has(cwd, sha) && ancestor()) return true;
	const main = '+refs/heads/main:refs/remotes/origin/main';
	if (!git(cwd, 'fetch', '-q', '--no-tags', '--unshallow', 'origin', main).ok)
		git(cwd, 'fetch', '-q', '--no-tags', 'origin', main);
	return has(cwd, sha) && ancestor();
}

const rawDiff = (cwd: string, from: string, to: string) =>
	git(cwd, 'diff', '--raw', '--no-abbrev', '--no-renames', from, to).out;

/**
 * I-301: the one rule for what a revert is. The commit this change exactly undoes, or null: its
 * tip says "This reverts commit <sha>" (as `git revert` writes it), that commit is in the history
 * of the main commit the change was made on, and the change turns every path back exactly as that
 * commit had found it, touching nothing else. A rule that only lets things move forward (a version
 * that must rise) does not hold such a change: undo is always possible. The branch name earns
 * nothing.
 */
export function revertedBy(cwd = '.', base = changeBase(cwd)): string | null {
	const message = git(cwd, 'log', '-1', '--format=%B', tipOf(cwd, base)).out;
	const sha = /This reverts commit ([0-9a-f]{40})/.exec(message)?.[1];
	if (!sha || !FULL_SHA.test(sha) || !inHistory(cwd, sha, base)) return null;
	if (!has(cwd, `${sha}^`)) return null;
	const undone = rawDiff(cwd, sha, `${sha}^`);
	if (!undone) return null;
	return rawDiff(cwd, base, 'HEAD') === undone ? sha : null;
}
