// I-323: the local gate check measures the tree the judge will measure, or nothing. The judge
// measures a PR on its merge ref: the pushed head merged into main as main is when the run starts.
// That is this workspace exactly when the workspace is its own HEAD (nothing uncommitted, nothing
// untracked) and HEAD already holds main's tip (just fetched): the merge then adds nothing. Any
// other tree gives a local verdict on code the judge never sees, so the check refuses it.
import { spawnSync } from 'node:child_process';

export type PrTree = { head: string; main: string | null; problems: string[] };

const git = (ws: string, args: string[]) => {
	const r = spawnSync('git', args, { cwd: ws, encoding: 'utf8' });
	return { ok: r.status === 0, out: (r.stdout ?? '').trimEnd(), err: (r.stderr ?? '').trim() };
};

/** Whether `ws` is the tree the PR's merge ref will have, after fetching `remote`'s main. */
export function prTree(ws: string, remote = 'origin'): PrTree {
	const problems: string[] = [];
	const head = git(ws, ['rev-parse', 'HEAD']).out;
	const dirty = git(ws, ['status', '--porcelain', '--untracked-files=all']).out;
	if (dirty) {
		const paths = dirty.split('\n').map((l) => l.slice(3));
		const shown = paths.slice(0, 5).join(', ') + (paths.length > 5 ? ', ...' : '');
		problems.push(
			`${paths.length} uncommitted or untracked files (${shown}): commit them, or move them out`
		);
	}
	const fetched = git(ws, ['fetch', '--quiet', remote, 'main']);
	if (!fetched.ok) problems.push(`could not fetch ${remote} main: ${fetched.err.split('\n')[0]}`);
	const main = fetched.ok ? git(ws, ['rev-parse', '--verify', '--quiet', 'FETCH_HEAD']).out : '';
	if (main && !git(ws, ['merge-base', '--is-ancestor', main, 'HEAD']).ok)
		problems.push(
			`main moved to ${main.slice(0, 7)}, which HEAD does not hold: merge ${remote}/main, run the lanes again`
		);
	return { head, main: main || null, problems };
}
