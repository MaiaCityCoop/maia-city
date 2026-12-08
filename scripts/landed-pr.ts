// I-141: which PR landed a commit on main, whatever the merge method. GitHub's commit-to-PR
// lookup comes first; the subject is only a fallback, and it reads both a squash title ending
// "(#N)" and GitHub's merge commit "Merge pull request #N from ...". 2026-12-08: #325 landed as
// a merge commit, the runner read only squash titles, and its gate changes never applied.
// No package imports: bisect and the gate runner use it.

export type PullOfCommit = { number: number; base: string; merge_commit_sha: string | null };

/** The PR a main commit's subject names, or null. */
export function prOfSubject(subject: string): number | null {
	const n =
		/\(#(\d+)\)\s*$/.exec(subject)?.[1] ?? /^Merge pull request #(\d+) from /.exec(subject)?.[1];
	return n ? Number(n) : null;
}

/**
 * The PR into main whose merge commit is `sha`; `lookup` asks GitHub for the PRs holding the
 * commit. When GitHub cannot be read or names none, the subject decides.
 */
export function landedPr(o: {
	sha: string;
	subject: string;
	lookup: (sha: string) => PullOfCommit[];
}): number | null {
	let pulls: PullOfCommit[] = [];
	if (o.sha)
		try {
			pulls = o.lookup(o.sha);
		} catch (e) {
			console.log(`GitHub did not say which PR holds ${o.sha}: ${(e as Error).message}`);
		}
	const hit = pulls.find((p) => p.base === 'main' && p.merge_commit_sha?.startsWith(o.sha));
	if (hit) return hit.number;
	if (pulls.length) return null;
	return prOfSubject(o.subject);
}

/** GitHub's commit-to-PR lookup through gh (GH_TOKEN in CI): the merged PRs holding `sha`. */
export function githubLookup(repo: string) {
	return (sha: string): PullOfCommit[] => {
		const p = Bun.spawnSync([
			'gh',
			'api',
			`repos/${repo}/commits/${sha}/pulls`,
			'--jq',
			'[.[] | select(.merged_at != null) | {number, base: .base.ref, merge_commit_sha}]'
		]);
		if (p.exitCode !== 0)
			throw new Error(p.stderr.toString().trim() || `gh api exit ${p.exitCode}`);
		return JSON.parse(p.stdout.toString() || '[]') as PullOfCommit[];
	};
}
