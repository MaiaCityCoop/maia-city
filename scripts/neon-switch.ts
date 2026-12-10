// I-242: how long of the next stage Neon kept the old function version answering. Neon keeps it
// 10-115 s after a deploy completes (I-160), and no code of ours shortens that, so the stage is
// judged without it. The deploy marks the moment neon deploy completed with a commit status
// (DEPLOYED); the switch runs from that mark, or from the stage's start if the stage began later
// (a re-run), to the first /health that serves the commit. No package imports: the gate runner
// and its gate use it.

/** The commit status the deploy sets once neon deploy has completed. */
export const DEPLOYED = 'neon/deployed';
/** Only the deploy job's own token may set the mark. */
const ACTIONS = 'github-actions[bot]';

export type CommitStatus = { context: string; created_at: string; creator?: { login?: string } };

/** When the newest mark of the deploy says neon deploy completed, in epoch seconds. */
export function deployedAt(statuses: CommitStatus[]): number | undefined {
	const marks = statuses
		.filter((s) => s.context === DEPLOYED && s.creator?.login === ACTIONS)
		.map((s) => Date.parse(s.created_at) / 1000)
		.filter(Number.isFinite);
	return marks.length ? Math.max(...marks) : undefined;
}

/** Whole seconds the stage waited on Neon's switch; 0 without a mark or once served before it. */
export function neonSwitch(o: {
	deployed: number | undefined;
	served: number;
	stageStarted: number;
}): number {
	if (o.deployed === undefined) return 0;
	return Math.max(0, Math.round(o.served - Math.max(o.deployed, o.stageStarted)));
}

/** The commit's statuses through gh (GH_TOKEN in CI): one request; none when GitHub cannot say. */
export function commitStatuses(repo: string, sha: string): CommitStatus[] {
	const p = Bun.spawnSync([
		'gh',
		'api',
		`repos/${repo}/commits/${sha}/statuses?per_page=100`,
		'--jq',
		'[.[] | {context, created_at, creator: {login: .creator.login}}]'
	]);
	if (p.exitCode !== 0) {
		console.log(`GitHub did not give ${sha.slice(0, 7)}'s statuses: ${p.stderr.toString().trim()}`);
		return [];
	}
	return JSON.parse(p.stdout.toString() || '[]') as CommitStatus[];
}
