// I-56: the pipeline promotes itself. A green main run brings main's tested commit to next; a
// signed release (I-11) brings the signed next commit to live. next and live take changes only
// through pull requests (repository rules), so the promoter opens one from a branch pointing at
// exactly the named commit and turns on auto-merge with a merge commit, whose second parent is
// that commit (the train, I-24). The forge is injected: scripts/promote-run.ts gives the real
// one (git and gh with the App token), the gate a stand-in.
import { git } from './bot-git';

export type Forge = {
	branchExists(branch: string): Promise<boolean>;
	pushBranch(branch: string, sha: string): Promise<void>;
	openPr(o: { head: string; base: string; title: string; body: string }): Promise<number>;
	autoMerge(pr: number, method: 'merge'): Promise<void>;
};

export type PromoteResult =
	| { pr: number }
	| { skipped: 'up_to_date' | 'conflict' | 'unknown_sha' | 'open' };

/** Opens the PR that brings `sha` (tested on `from`) into `to`; `to` is origin/<to> or a branch. */
export async function promote(o: {
	dir: string;
	from: string;
	to: string;
	sha: string;
	forge: Forge;
}): Promise<PromoteResult> {
	const { dir, from, to, sha, forge } = o;
	if (!/^[0-9a-f]{40}$/.test(sha) || !git(dir, 'cat-file', '-e', `${sha}^{commit}`).ok)
		return { skipped: 'unknown_sha' };
	const base = git(dir, 'rev-parse', '--verify', '-q', `origin/${to}`).ok ? `origin/${to}` : to;
	if (git(dir, 'merge-base', '--is-ancestor', sha, base).ok) return { skipped: 'up_to_date' };
	// A merge GitHub could not make is left to a person; nothing is pushed or opened.
	if (!git(dir, 'merge-tree', '--write-tree', base, sha).ok) return { skipped: 'conflict' };
	const branch = promoteBranch(to, sha);
	if (await forge.branchExists(branch)) return { skipped: 'open' };
	await forge.pushBranch(branch, sha);
	const pr = await forge.openPr({
		head: branch,
		base: to,
		title: `Promote ${from} ${sha.slice(0, 7)} to ${to}`,
		body: [
			`Brings ${from} at ${sha} to ${to} (I-56${to === 'live' ? ', signed release I-11' : ''}).`,
			'It merges itself with a merge commit once its required checks pass, so the train stays readable (I-24).'
		].join('\n\n')
	});
	await forge.autoMerge(pr, 'merge');
	return { pr };
}

/** The branch a promotion of `sha` into `to` is opened from. */
export const promoteBranch = (to: string, sha: string) => `promote/${to}-${sha.slice(0, 7)}`;

// I-81: landing a promotion PR lives beside the other gh commands.
export { landOpen, landPr, type Sh } from './gh';
