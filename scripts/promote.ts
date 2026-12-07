// I-56: the pipeline promotes itself. A green main run merges main's tested commit into next; a
// signed release (I-11) merges the signed next commit into live. Always exactly the named commit,
// as a merge commit whose second parent it is (the train, I-24). The push is injected:
// scripts/promote-run.ts gives the real one, the gate a stand-in.

import { git } from './bot-git';

export type PromoteResult =
	{ merged: string } | { skipped: 'up_to_date' | 'conflict' | 'unknown_sha' };

/** Merges `sha` (tested on `from`) into `to` and pushes `to`. `to` is a local branch or origin/<to>. */
export async function promote(o: {
	dir: string;
	from: string;
	to: string;
	sha: string;
	push: (branch: string) => Promise<void>;
}): Promise<PromoteResult> {
	const { dir, from, to, sha, push } = o;
	if (!/^[0-9a-f]{40}$/.test(sha) || !git(dir, 'cat-file', '-e', `${sha}^{commit}`).ok)
		return { skipped: 'unknown_sha' };
	const base = git(dir, 'rev-parse', '--verify', '-q', `origin/${to}`).ok ? `origin/${to}` : to;
	if (git(dir, 'merge-base', '--is-ancestor', sha, base).ok) return { skipped: 'up_to_date' };
	const back = git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').out;
	git(dir, 'checkout', '-qf', '-B', to, base);
	const msg = `Promote ${from} ${sha.slice(0, 7)} to ${to}`;
	if (!git(dir, 'merge', '--no-ff', '--no-edit', '-m', msg, sha).ok) {
		git(dir, 'merge', '--abort');
		git(dir, 'checkout', '-qf', back);
		return { skipped: 'conflict' };
	}
	const merged = git(dir, 'rev-parse', 'HEAD').out;
	await push(to);
	git(dir, 'checkout', '-qf', back);
	return { merged };
}
