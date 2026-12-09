// I-22: a red main heals itself. Once I-10 blames a commit, revert it on its own branch from
// main's tip and open a PR with auto-merge, so the revert lands when its required checks pass.
// The forge (GitHub) is injected: scripts/revert-pr.ts gives the real one, the gate a stand-in.
import type { Guilty } from './bisect';
import { git } from './bot-git';

export type Forge = {
	branchExists(branch: string): Promise<boolean>;
	push(branch: string): Promise<void>;
	openPr(o: { branch: string; base: string; title: string; body: string }): Promise<number>;
	autoMerge(pr: number): Promise<void>;
};

export type RevertResult =
	| { pr: number }
	| { skipped: 'revert_of_revert' | 'branch_exists' | 'already_reverted' | 'conflict' };

function must(dir: string, ...args: string[]): string {
	const r = git(dir, ...args);
	if (!r.ok) throw new Error(`git ${args.join(' ')}: ${r.err}`);
	return r.out;
}

/**
 * I-202: one revert branch per red commit, named only by the commit (its PR, else its sha). The
 * main run and the next run blame the same commit; one knew its intent, the other did not, so
 * revert/I-184 and revert/pr-453 were both opened 20 s apart (#461, #462).
 */
export const revertBranch = (g: Guilty) => `revert/${g.pr ? `pr-${g.pr}` : g.sha.slice(0, 12)}`;

/**
 * Reverts `guilty` on its revert branch from `base`, main's current tip, then pushes, opens the
 * PR into main and turns auto-merge on. A branch another run pushed meanwhile is skipped too.
 */
export async function openRevert(o: {
	dir: string;
	base: string;
	guilty: Guilty;
	intent: string | null;
	gates: string[];
	forge: Forge;
}): Promise<RevertResult> {
	const { dir, base, guilty, intent, gates, forge } = o;
	// Two reverts in a row mean a person must look.
	if (/^Revert "/.test(guilty.subject)) return { skipped: 'revert_of_revert' };
	const branch = revertBranch(guilty);
	if (await forge.branchExists(branch)) return { skipped: 'branch_exists' };
	const reverted = must(
		dir,
		'log',
		'--format=%H',
		'--grep',
		`This reverts commit ${guilty.sha}`,
		base
	);
	if (reverted) return { skipped: 'already_reverted' };

	must(dir, 'checkout', '-qf', '-B', branch, base);
	if (!git(dir, 'revert', '--no-edit', guilty.sha).ok) {
		git(dir, 'revert', '--abort');
		must(dir, 'checkout', '-qf', base);
		git(dir, 'branch', '-D', branch);
		return { skipped: 'conflict' };
	}
	try {
		await forge.push(branch);
	} catch (e) {
		// Another run pushed the same branch between our check and our push: that one is the revert.
		if (await forge.branchExists(branch)) return { skipped: 'branch_exists' };
		throw e;
	}
	const pr = await forge.openPr({
		branch,
		base: 'main',
		title: `Revert "${guilty.subject}"`,
		body: [
			`Main turned red after ${guilty.sha}${intent ? ` (${intent})` : ''}: ${gates.join(', ')} failed.`,
			`The gate runner bisected main and blamed this commit, so it is reverted here. This PR merges itself once its checks pass (I-22).`,
			intent ? `${intent} is back in working; fix it there and ship it again.` : ''
		]
			.filter(Boolean)
			.join('\n\n')
	});
	await forge.autoMerge(pr);
	return { pr };
}
