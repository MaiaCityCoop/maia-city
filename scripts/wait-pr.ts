// I-105: the one way to wait for a PR's checks. I-319: it asks live, not GitHub: live holds every
// open PR's snapshot (pr_facts, written by GitHub's webhook and the healing pass, one classifier in
// api/checks.ts), so waiting spends none of the login's GitHub requests. Each look is one read of
// /webhooks/github/pr/<pr>, at most one per PR every 30 s (shared on this machine through a small
// file). I-197: it settles only on the commit it waits for (by default the local HEAD of the PR's
// branch), never on an older commit's checks, and a PR into main is settled only once the judge's
// own check has reported.
//   bun scripts/wait-pr.ts <pr> [minutes]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHECK } from '../api/checks';
import { API } from '../api/provenance';
import { retry } from '../api/retry';
import type { PrFacts } from '../src/lib/waiting';

export const EVERY_MS = 30_000;

export type PrChecks = {
	/** OPEN while live holds the PR's snapshot; CLOSED once its row is gone after being seen. */
	state: string;
	/** The commit these checks belong to and the PR's base. */
	head?: string;
	base?: string;
	failed: string[];
	pending: string[];
	passed: string[];
};

/** Live's answer for one PR: its snapshot, or null when live holds none. */
type Snapshot = { head_sha: string | null; facts: PrFacts } | null;

/** The snapshot as the wait reads it: the one classifier already sorted every check. */
export function fromSnapshot(s: Snapshot): PrChecks {
	if (!s) return { state: 'CLOSED', failed: [], pending: [], passed: [] };
	const named = (state: string) =>
		s.facts.checks.filter((c) => c.state === state).map((c) => c.name);
	return {
		state: 'OPEN',
		...(s.head_sha ? { head: s.head_sha } : {}),
		...(s.facts.base ? { base: s.facts.base } : {}),
		failed: named('failed'),
		pending: named('running'),
		passed: named('passed')
	};
}

async function readPr(pr: number): Promise<Snapshot> {
	const res = await fetch(`${process.env.MAIA_API ?? API.live}/webhooks/github/pr/${pr}`, {
		signal: AbortSignal.timeout(10_000)
	});
	if (res.status === 404) return null;
	if (!res.ok) throw new Error(`live /webhooks/github/pr/${pr}: ${res.status}`);
	return (await res.json()) as Snapshot;
}

/** The judge's own check (api/forge.ts CHECK_NAME): a PR into main is not done before it reports. */
const JUDGE = CHECK.judge.name;

/**
 * Done: no longer open, or the checks are the awaited head's, none is still running, and on a PR
 * into main the judge has reported (between the gates plan and its queued jobs nothing runs).
 */
const settled = (c: PrChecks, head?: string) =>
	c.state !== 'OPEN' ||
	((!head || c.head === head) &&
		!c.pending.length &&
		c.passed.length + c.failed.length > 0 &&
		(c.base !== 'main' || [...c.passed, ...c.failed].includes(JUDGE)));

type Deps = {
	read?: (pr: number) => PrChecks | Promise<PrChecks>;
	dir?: string;
	sleep?: (ms: number) => Promise<void>;
	now?: () => number;
	deadlineMs?: number;
	/** The commit to wait for; checks of any other commit never settle the wait. */
	head?: string;
};

export async function waitPr(pr: number, d: Deps = {}): Promise<PrChecks> {
	const file = join(d.dir ?? tmpdir(), `maia-pr-${pr}.json`);
	const now = d.now ?? Date.now;
	let seenOpen = false;
	const look = async (): Promise<PrChecks> => {
		const seen = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
		// Someone looked less than 30 s ago at the same commit: their answer is ours, running or done.
		const same = !d.head || seen?.checks?.head === d.head;
		if (seen && same && now() - seen.at < EVERY_MS) return seen.checks;
		const checks = await (d.read ?? (async (n: number) => fromSnapshot(await readPr(n))))(pr);
		writeFileSync(file, JSON.stringify({ at: now(), checks }));
		return checks;
	};
	return retry(
		async () => {
			const checks = await look();
			// No snapshot of a PR this wait never saw open: GitHub has not reported it to live yet.
			if (checks.state !== 'OPEN' && !seenOpen)
				throw new Error(`live holds no snapshot of #${pr} yet`);
			seenOpen ||= checks.state === 'OPEN';
			if (checks.state === 'OPEN' && d.head && checks.head !== d.head)
				throw new Error(
					`waiting for ${d.head.slice(0, 7)}, live shows ${checks.head?.slice(0, 7)}`
				);
			if (!settled(checks, d.head))
				throw new Error(`still running: ${checks.pending.join(', ') || JUDGE}`);
			return checks;
		},
		{
			attempts: Number.POSITIVE_INFINITY,
			baseMs: EVERY_MS,
			maxMs: 2 * EVERY_MS,
			minMs: () => EVERY_MS,
			deadlineMs: d.deadlineMs ?? 30 * 60_000,
			sleep: d.sleep
		}
	);
}

const git = (...args: string[]) =>
	Bun.spawnSync(['git', ...args])
		.stdout.toString()
		.trim();

/** The local HEAD when this checkout is on the PR's branch: what was just pushed. */
function localHead(pr: number): string | undefined {
	const p = Bun.spawnSync([
		'gh',
		'pr',
		'view',
		String(pr),
		'--json',
		'headRefName',
		'-q',
		'.headRefName'
	]);
	const branch = p.exitCode === 0 ? p.stdout.toString().trim() : '';
	if (!branch || git('rev-parse', '--abbrev-ref', 'HEAD') !== branch) return undefined;
	return git('rev-parse', 'HEAD') || undefined;
}

if (import.meta.main) {
	const [pr, minutes] = process.argv.slice(2).map(Number);
	if (!pr) throw new Error('usage: bun scripts/wait-pr.ts <pr> [minutes]');
	const checks = await waitPr(pr, {
		...(minutes ? { deadlineMs: minutes * 60_000 } : {}),
		head: localHead(pr)
	});
	console.log(JSON.stringify(checks));
	if (checks.failed.length) process.exit(1);
}
