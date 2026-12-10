// I-10: find the commit that turned main red. main's first-parent history is one commit per PR
// (one per intent); its subject names the PR, squashed "(#PR)" or merged (I-141: landed-pr).
// Binary search between the last green commit and the red one, in about log2(n) checks.
import { prOfSubject } from './landed-pr';

export type Guilty = { sha: string; subject: string; pr: number | null };

function git(dir: string, ...args: string[]): string {
	const p = Bun.spawnSync(['git', ...args], { cwd: dir });
	if (p.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${p.stderr.toString().trim()}`);
	return p.stdout.toString().trim();
}

function isAncestor(dir: string, a: string, b: string): boolean {
	return Bun.spawnSync(['git', 'merge-base', '--is-ancestor', a, b], { cwd: dir }).exitCode === 0;
}

/**
 * The first commit after `good` up to `bad` for which `check` fails, or null when nobody can be
 * blamed: `bad` passes again (flaky), or the boundary before the range fails `check` too (I-303:
 * the red was there before the range, or the limit tightened since). The boundary is `good` when
 * it is an ancestor of `bad`, else `bad`'s first parent. A `good` that landed after `bad` and
 * passes means main is green again past the red run: nobody is blamed for a stale red.
 * `check(sha)` must check out and measure that commit itself; it returns true when green.
 */
export async function findGuilty(opts: {
	dir: string;
	good: string | null;
	bad: string;
	check: (sha: string) => Promise<boolean>;
	say?: (why: string) => void;
}): Promise<Guilty | null> {
	const { dir, good, bad, check } = opts;
	const say = opts.say ?? (() => {});
	const tip = git(dir, 'rev-parse', bad);
	// Confirm red first: a red run that passes again blames nobody.
	if (await check(tip)) return (say(`${tip.slice(0, 7)} passes again: flaky`), null);
	if (good && good !== tip && isAncestor(dir, tip, good) && (await check(good)))
		return (say(`${good.slice(0, 7)} landed after ${tip.slice(0, 7)} and passes: stale`), null);
	const base = good && good !== tip && isAncestor(dir, good, tip) ? good : parentOf(dir, tip);
	const range = base
		? git(dir, 'rev-list', '--first-parent', '--reverse', `${base}..${tip}`).split('\n')
		: [tip];
	if (base && !(await check(base)))
		return (say(`${base.slice(0, 7)}, before the range, fails too: not the range's red`), null);
	// Invariant: base is green, everything before lo is green, range[hi] is red.
	let lo = 0;
	let hi = range.length - 1;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (await check(range[mid])) lo = mid + 1;
		else hi = mid;
	}
	const sha = range[hi];
	const subject = git(dir, 'log', '-1', '--format=%s', sha);
	return { sha, subject, pr: prOfSubject(subject) };
}

/** A commit's first parent, or null for a root commit. */
function parentOf(dir: string, sha: string): string | null {
	const p = Bun.spawnSync(['git', 'rev-parse', '--verify', '-q', `${sha}^1`], { cwd: dir });
	return p.exitCode === 0 ? p.stdout.toString().trim() : null;
}
