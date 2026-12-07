// I-24: the train a promotion carried. next moves only by merging main (a merge commit whose
// second parent is main's tip), so the train is main's commits after the previous promotion.

function git(dir: string, ...args: string[]) {
	const p = Bun.spawnSync(['git', ...args], { cwd: dir });
	return p.exitCode === 0 ? p.stdout.toString().trim() : null;
}

/** good: main's commit already on next before; bad: main's tip the merge brought. Null if `head` is no merge. */
export function trainRange(dir: string, head = 'HEAD'): { good: string; bad: string } | null {
	const bad = git(dir, 'rev-parse', '--verify', '-q', `${head}^2`);
	const before = git(dir, 'rev-parse', '--verify', '-q', `${head}^1`);
	if (!bad || !before) return null;
	const good = git(dir, 'merge-base', before, bad);
	return good ? { good, bad } : null;
}
