// I-83: which intents each branch holds, read from the commits themselves. A commit names its
// intents in "Intent: I-n" trailers or in its subject, "(I-n)" or "(I-n, I-m)". A reverted commit
// does not count; reverting the revert brings it back. No package imports.

export type Delivered = { name: string; sha: string; next: boolean; live: boolean };
export type BranchReport = { intents: Delivered[]; reverted: string[] };
type Commit = { sha: string; subject: string; body: string };

const GROUP = /\((I-\d+(?:\s*,\s*I-\d+)*)\)/g;
const TRAILER = /^Intent:\s*(I-\d+(?:\s*,\s*I-\d+)*)\s*$/gm;

function namesOf(c: Commit): string[] {
	const groups = [...c.subject.matchAll(GROUP), ...c.body.matchAll(TRAILER)];
	return [...new Set(groups.flatMap((m) => m[1]!.match(/I-\d+/g)!))];
}

/** I-379: the commits a commit message says it reverts, in order. */
export const revertedShas = (message: string): string[] =>
	[...message.matchAll(/This reverts commit ([0-9a-f]{40})/g)].map((m) => m[1]!);

/** The branch's commits, newest first, merges left out (a promotion only repeats main). */
function log(dir: string, ref: string): Commit[] {
	const p = Bun.spawnSync(
		['git', 'log', '--no-merges', '--topo-order', '--format=%H%x00%s%x00%b%x01', ref, '--'],
		{ cwd: dir }
	);
	if (p.exitCode !== 0) throw new Error(`git log ${ref}: ${p.stderr.toString().trim()}`);
	return p.stdout
		.toString()
		.split('\x01')
		.map((entry) => entry.trim().split('\x00'))
		.filter((f) => f.length === 3)
		.map(([sha, subject, body]) => ({ sha: sha!, subject: subject!, body: body! }));
}

/** Each intent's commits that still count, and the intents whose commits were taken back. */
function counted(commits: Commit[]) {
	const undone = new Set<string>();
	const held = new Map<string, string[]>();
	const lost = new Set<string>();
	for (const c of commits) {
		if (undone.has(c.sha)) {
			for (const n of namesOf(c)) lost.add(n);
			continue;
		}
		for (const sha of revertedShas(c.body)) undone.add(sha);
		if (c.subject.startsWith('Revert ')) continue;
		for (const n of namesOf(c)) held.set(n, [...(held.get(n) ?? []), c.sha]);
	}
	return { held, reverted: [...lost].filter((n) => !held.has(n)) };
}

/** True when the served commit contains the branch's head: its deploy is done (I-106). */
export function holds(dir: string, served: string, ref: string): boolean {
	const p = Bun.spawnSync(['git', 'merge-base', '--is-ancestor', ref, served], { cwd: dir });
	return p.exitCode === 0;
}

/** An intent is on next or live only when every one of its commits on main is. */
export function branchReport(
	dir: string,
	refs: { main: string; next: string; live: string }
): BranchReport {
	const main = counted(log(dir, refs.main));
	const on = (ref: string) => new Set(log(dir, ref).map((c) => c.sha));
	const next = on(refs.next);
	const live = on(refs.live);
	const intents = [...main.held].map(([name, shas]) => ({
		name,
		sha: shas[0]!,
		next: shas.every((s) => next.has(s)),
		live: shas.every((s) => live.has(s))
	}));
	return { intents, reverted: main.reverted };
}
