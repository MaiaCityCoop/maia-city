// I-105: the one way to wait for a PR's checks. Several agent sessions share one login's GitHub
// requests, so each look is a single GraphQL query, at most one per PR every 30 s (shared on this
// machine through a small file), and rarer when little quota is left. I-197: it settles only on
// the commit it waits for (by default the local HEAD of the PR's branch), never on an older
// commit's checks, and a PR into main is settled only once the judge's own check has reported.
//   bun scripts/wait-pr.ts <pr> [minutes]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHECK } from '../api/checks';
import { retry } from '../api/retry';

export const EVERY_MS = 30_000;
const LOW = 500;
const LOW_EVERY_MS = 5 * 60_000;

export type PrChecks = {
	state: string;
	/** The commit these checks belong to, its branch and the PR's base. */
	head?: string;
	headRef?: string;
	base?: string;
	failed: string[];
	pending: string[];
	passed: string[];
	/** GraphQL requests left this hour. */
	remaining: number;
};

const QUERY = `query($owner: String!, $name: String!, $pr: Int!) {
  rateLimit { remaining }
  repository(owner: $owner, name: $name) { pullRequest(number: $pr) { state headRefOid headRefName baseRefName
    commits(last: 1) { nodes { commit { oid statusCheckRollup { contexts(first: 100) { nodes {
      ... on CheckRun { name status conclusion }
      ... on StatusContext { context state }
    } } } } } } } } }`;

type Context = { name?: string; status?: string; conclusion?: string } & {
	context?: string;
	state?: string;
};

const FAILED = /FAILURE|ERROR|TIMED_OUT|CANCELLED|ACTION_REQUIRED/;

function bucket(c: Context) {
	if (c.context) return c.state === 'PENDING' || c.state === 'EXPECTED' ? 'pending' : c.state!;
	return c.status === 'COMPLETED' ? c.conclusion! : 'pending';
}

function readPr(pr: number): PrChecks {
	const args = ['-F', 'owner={owner}', '-F', 'name={repo}', '-F', `pr=${pr}`];
	const p = Bun.spawnSync(['gh', 'api', 'graphql', '-f', `query=${QUERY}`, ...args]);
	if (p.exitCode !== 0) throw new Error(p.stderr.toString().trim());
	const { data } = JSON.parse(p.stdout.toString());
	const found = data.repository.pullRequest;
	const commit = found.commits.nodes[0]?.commit;
	const contexts: Context[] = commit?.statusCheckRollup?.contexts.nodes ?? [];
	const out: PrChecks = {
		state: found.state,
		head: commit?.oid ?? found.headRefOid,
		headRef: found.headRefName,
		base: found.baseRefName,
		failed: [],
		pending: [],
		passed: [],
		remaining: data.rateLimit.remaining
	};
	for (const c of contexts) {
		const b = bucket(c);
		const list = b === 'pending' ? out.pending : FAILED.test(b) ? out.failed : out.passed;
		list.push(c.name ?? c.context!);
	}
	return out;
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
	read?: (pr: number) => PrChecks;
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
	let remaining = LOW;
	const look = (): PrChecks => {
		const seen = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
		// Someone looked less than 30 s ago at the same commit: their answer is ours, running or done.
		const same = !d.head || seen?.checks?.head === d.head;
		if (seen && same && now() - seen.at < EVERY_MS) return seen.checks;
		const checks = (d.read ?? readPr)(pr);
		writeFileSync(file, JSON.stringify({ at: now(), checks }));
		return checks;
	};
	return retry(
		async () => {
			const checks = look();
			remaining = checks.remaining;
			if (checks.state === 'OPEN' && d.head && checks.head !== d.head)
				throw new Error(
					`waiting for ${d.head.slice(0, 7)}, GitHub shows ${checks.head?.slice(0, 7)}`
				);
			if (!settled(checks, d.head))
				throw new Error(`still running: ${checks.pending.join(', ') || JUDGE}`);
			return checks;
		},
		{
			attempts: Number.POSITIVE_INFINITY,
			baseMs: EVERY_MS,
			maxMs: 2 * EVERY_MS,
			minMs: () => (remaining < LOW ? LOW_EVERY_MS : EVERY_MS),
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
