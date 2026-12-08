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
 * The first commit after `good` up to `bad` for which `check` fails, or null when `bad`
 * passes again (flaky: nobody is guilty). Without a usable `good`, only `bad` is blamed.
 * `check(sha)` must check out and measure that commit itself; it returns true when green.
 */
export async function findGuilty(opts: {
	dir: string;
	good: string | null;
	bad: string;
	check: (sha: string) => Promise<boolean>;
}): Promise<Guilty | null> {
	const { dir, good, bad, check } = opts;
	const range =
		good && good !== bad && isAncestor(dir, good, bad)
			? git(dir, 'rev-list', '--first-parent', '--reverse', `${good}..${bad}`).split('\n')
			: [git(dir, 'rev-parse', bad)];
	// Confirm red first: a red run that passes again blames nobody.
	if (await check(range[range.length - 1])) return null;
	// Invariant: everything before lo is green (or unknown), range[hi] is red.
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
