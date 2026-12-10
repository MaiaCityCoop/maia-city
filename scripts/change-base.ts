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
