// I-319: the op behind GET /pr/<n> (scripts/wait-pr.ts) answers one PR's stored snapshot, only to
// its declared system principal: a person or an agent reads PRs through intent.changes instead.
import { afterAll, beforeAll, expect, test } from 'bun:test';

let stop = async () => {};
beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-pr-snapshot-op-${process.pid}`
	});
	stop = local.stop;
	await local.adapters.db.query(
		`INSERT INTO pr_facts (pr_number, head_sha, facts) VALUES (7, $1, $2)`,
		['b'.repeat(40), JSON.stringify({ conflict: false, review: false, queued: false, checks: [] })]
	);
});
afterAll(() => stop());

test('pipeline.pr answers the stored snapshot, or null, as the PR reader only', async () => {
	const { runSystem, runOp } = await import('../api/ops');
	expect(await runSystem('prs', 'pipeline.pr', { pr: 7 })).toMatchObject({
		head_sha: 'b'.repeat(40)
	});
	expect(await runSystem('prs', 'pipeline.pr', { pr: 8 })).toBeNull();
	await expect(runSystem('github', 'pipeline.pr', { pr: 7 })).rejects.toThrow();
	const admin = { id: 'u-a', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false } as const;
	await expect(runOp('pipeline.pr', { pr: 7 }, admin as never)).rejects.toThrow();
});
