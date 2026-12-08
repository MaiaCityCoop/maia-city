// git and gh for the jobs that act with the GitHub App's token (I-22 revert, I-56 promote).
// No package imports: these jobs never run `bun install`.
import { retry, type RetryOptions } from './retry';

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
		/** Opens a PR and returns its number. */
		openPr: async (o: { head: string; base: string; title: string; body: string }) => {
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
				o.body
			]);
			const n = /\/pull\/(\d+)/.exec(url)?.[1];
			if (!n) throw new Error(`no PR number in "${url}"`);
			return Number(n);
		}
	};
}

/** Runs a command; the promote job's gh and git, or a stand-in. */
export type Sh = (cmd: string[]) => { code: number | null; out: string; err: string };

/**
 * I-81: lands a promotion PR. Auto-merge with a merge commit (the train, I-24); a PR that is
 * already green cannot take auto-merge (GitHub: 'clean status'), so it is merged at once.
 */
export async function landPr(
	sh: Sh,
	pr: number,
	wait: Partial<RetryOptions> = {}
): Promise<'auto' | 'merged'> {
	const merge = (...flags: string[]) =>
		sh(['gh', 'pr', 'merge', String(pr), ...flags, '--merge', '--delete-branch']);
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
