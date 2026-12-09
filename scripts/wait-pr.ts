// I-105: the one way to wait for a PR's checks. Several agent sessions share one login's GitHub
// requests, so each look is a single GraphQL query, at most one per PR every 30 s (shared on this
// machine through a small file), and rarer when little quota is left.
//   bun scripts/wait-pr.ts <pr> [minutes]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { retry } from '../api/retry';

export const EVERY_MS = 30_000;
const LOW = 500;
const LOW_EVERY_MS = 5 * 60_000;

export type PrChecks = {
	state: string;
	failed: string[];
	pending: string[];
	passed: string[];
	/** GraphQL requests left this hour. */
	remaining: number;
};

const QUERY = `query($owner: String!, $name: String!, $pr: Int!) {
  rateLimit { remaining }
  repository(owner: $owner, name: $name) { pullRequest(number: $pr) { state
    commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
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
	const contexts: Context[] =
		found.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? [];
	const out: PrChecks = {
		state: found.state,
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

/** Done: no longer open, or checks exist and none is still running. */
const settled = (c: PrChecks) =>
	c.state !== 'OPEN' || (!c.pending.length && c.passed.length + c.failed.length > 0);

type Deps = {
	read?: (pr: number) => PrChecks;
	dir?: string;
	sleep?: (ms: number) => Promise<void>;
	now?: () => number;
	deadlineMs?: number;
};

export async function waitPr(pr: number, d: Deps = {}): Promise<PrChecks> {
	const file = join(d.dir ?? tmpdir(), `maia-pr-${pr}.json`);
	const now = d.now ?? Date.now;
	let remaining = LOW;
	const look = (): PrChecks => {
		const seen = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
		// Someone looked less than 30 s ago: their answer is ours, running or done.
		if (seen && now() - seen.at < EVERY_MS) return seen.checks;
		const checks = (d.read ?? readPr)(pr);
		writeFileSync(file, JSON.stringify({ at: now(), checks }));
		return checks;
	};
	return retry(
		async () => {
			const checks = look();
			remaining = checks.remaining;
			if (!settled(checks)) throw new Error(`still running: ${checks.pending.join(', ')}`);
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

if (import.meta.main) {
	const [pr, minutes] = process.argv.slice(2).map(Number);
	if (!pr) throw new Error('usage: bun scripts/wait-pr.ts <pr> [minutes]');
	const checks = await waitPr(pr, minutes ? { deadlineMs: minutes * 60_000 } : {});
	console.log(JSON.stringify(checks));
	if (checks.failed.length) process.exit(1);
}
