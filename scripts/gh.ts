// git and gh for the jobs that act with the GitHub App's token (I-22 revert, I-56 promote).
// No package imports: these jobs never run `bun install`.
import { retry, type RetryOptions } from '../api/retry';
import { REPOSITORY } from '../api/urls';

/** The repository every gh call from a sandbox names (I-269): origin may point at a proxy there. */
export const REPO = REPOSITORY;

export function tools(dir: string) {
	const sh = (cmd: string[]) => {
		const p = Bun.spawnSync(cmd, { cwd: dir });
		return { code: p.exitCode, out: p.stdout.toString().trim(), err: p.stderr.toString().trim() };
	};
	const must = (cmd: string[]) => {
		const r = sh(cmd);
		if (r.code !== 0) throw new Error(`${cmd.slice(0, 3).join(' ')}: ${r.err}`);
		return r.out;
	};
	return {
		sh,
		must,
		// ls-remote exits 2 when no such branch exists.
		branchExists: async (b: string) =>
			sh(['git', 'ls-remote', '--exit-code', '--heads', 'origin', b]).code === 0,
		/** Opens a PR (a draft with draft, I-215) and returns its number. */
		openPr: async (o: {
			head: string;
			base: string;
			title: string;
			body: string;
			draft?: boolean;
		}) => {
			const url = must([
				'gh',
				'pr',
				'create',
				'--base',
				o.base,
				'--head',
				o.head,
				'--title',
				o.title,
				'--body',
				o.body,
				...(o.draft ? ['--draft'] : [])
			]);
			const n = /\/pull\/(\d+)/.exec(url)?.[1];
			if (!n) throw new Error(`no PR number in "${url}"`);
			return Number(n);
		}
	};
}

/** Runs a command; the promote job's gh and git, or a stand-in. */
export type Sh = (cmd: string[]) => { code: number | null; out: string; err: string };

/** GitHub's merge states in which a PR can be merged now (I-163). */
// I-252: one set, in the planner live and the reconcile script share.
export { MERGEABLE_NOW } from '../api/reconcile';
import { MERGEABLE_NOW } from '../api/reconcile';

/**
 * GitHub's mergeStateStatus once it has computed it, or null when it cannot say. A PR opened on a
 * commit whose checks already ran answers UNKNOWN for a few seconds; that is waited out (I-163).
 */
export async function mergeState(
	sh: Sh,
	pr: number,
	wait: Partial<RetryOptions> = {}
): Promise<string | null> {
	const read = async () => {
		const r = sh([
			'gh',
			'pr',
			'view',
			String(pr),
			'--json',
			'mergeStateStatus',
			'-q',
			'.mergeStateStatus'
		]);
		if (r.code !== 0) return null;
		if (!r.out || r.out === 'UNKNOWN') throw new Error(`#${pr}: merge state not computed yet`);
		return r.out;
	};
	// null: the merge state is still unknown after the retries, and callers treat it so
	return retry(read, { attempts: 6, baseMs: 1_000, maxMs: 4_000, ...wait }).catch(() => null);
}

/**
 * I-81, I-163: lands a promotion PR with a merge commit (the train, I-24). A PR whose checks are
 * already green is merged at once: GitHub accepts auto-merge on it while it still computes the
 * PR's state, and then never fires it, because no check finishes after that (PR #378 sat open
 * 11 minutes, 2026-12-08). Only a PR still waiting on checks gets auto-merge.
 */
export async function landPr(
	sh: Sh,
	pr: number,
	wait: Partial<RetryOptions> = {}
): Promise<'auto' | 'merged'> {
	const merge = (...flags: string[]) =>
		sh(['gh', 'pr', 'merge', String(pr), ...flags, '--merge', '--delete-branch']);
	if (MERGEABLE_NOW.has((await mergeState(sh, pr, wait)) ?? '')) {
		const now = merge();
		if (now.code === 0) return 'merged';
	}
	// null: a refusal that waiting cannot change.
	const attempt = async () => {
		const auto = merge('--auto');
		if (auto.code === 0) return { landed: 'auto' as const };
		// I-96: 'unstable status' (a check still reporting) refuses auto-merge like 'clean status'.
		if (!/(clean|unstable) status/i.test(auto.err))
			return { refused: `gh pr merge --auto #${pr}: ${auto.err}` };
		const now = merge();
		if (now.code === 0) return { landed: 'merged' as const };
		throw new Error(`gh pr merge #${pr}: ${now.err}`);
	};
	const r = await retry(attempt, { attempts: 6, baseMs: 2_000, maxMs: 15_000, ...wait });
	if (r.refused) throw new Error(r.refused);
	return r.landed!;
}

/** I-81: a promotion an earlier run opened and left open is landed by the next run. */
export async function landOpen(sh: Sh, branch: string) {
	const pr = openPrOf(sh, branch);
	return pr ? { pr, landed: await landPr(sh, pr) } : null;
}

/** The number of the open PR from `branch`, or null when it has none. */
export function openPrOf(sh: Sh, branch: string): number | null {
	const found = sh([
		'gh',
		'pr',
		'list',
		'--head',
		branch,
		'--state',
		'open',
		'--json',
		'number',
		'-q',
		'.[0].number'
	]);
	const pr = Number(found.out);
	return found.code === 0 && Number.isInteger(pr) && pr > 0 ? pr : null;
}
