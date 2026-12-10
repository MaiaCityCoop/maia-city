// G (I-197) wait-pr reads the pushed head's checks, never an older commit's. Seen 2026-12-09 on
// PR #441: after a push, `bun scripts/wait-pr.ts 441` returned the earlier commit's red gates and
// judge twice while the new head's checks were still running (gh pr checks showed them pending),
// and a run can look settled between the gates plan and the queued measure jobs, before the judge
// reports. Now the wait settles only on the commit it was asked about (by default the local HEAD of
// the PR's branch), ignores a shared answer for another commit, and on a PR into main waits for the
// judge's own check.
import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const checks = (head: string, o: { failed?: string[]; pending?: string[]; passed?: string[] }) => ({
	state: 'OPEN',
	head,
	base: 'main',
	failed: o.failed ?? [],
	pending: o.pending ?? [],
	passed: o.passed ?? []
});

function deps(answers: ReturnType<typeof checks>[]) {
	let time = 1_000_000;
	const d = {
		dir: mkdtempSync(join(tmpdir(), 'maia-wait-head-')),
		calls: 0,
		now: () => time,
		read: () => answers[Math.min(d.calls++, answers.length - 1)],
		sleep: async (ms: number) => void (time += ms),
		deadlineMs: 60 * 60_000
	};
	return d;
}

test("an older commit's finished checks never settle the wait for the pushed head", async () => {
	const { waitPr } = await import('../scripts/wait-pr');
	const d = deps([
		checks(OLD, { failed: ['gates / gates', 'maia judge'], passed: ['ci'] }),
		checks(NEW, { pending: ['lanes'], passed: ['gates / plan'] }),
		checks(NEW, { passed: ['gates / plan', 'gates / gates', 'ci', 'maia judge'] })
	]);
	const out = await waitPr(441, { ...d, head: NEW });
	expect(out.head).toBe(NEW);
	expect(out.failed).toEqual([]);
	expect(d.calls).toBe(3);
});

test('a shared answer about another commit is not reused, however fresh', async () => {
	const { waitPr } = await import('../scripts/wait-pr');
	const d = deps([checks(NEW, { passed: ['ci', 'gates / gates', 'maia judge'] })]);
	const stale = checks(OLD, { failed: ['gates / gates', 'maia judge'] });
	writeFileSync(join(d.dir, 'maia-pr-441.json'), JSON.stringify({ at: d.now(), checks: stale }));
	const out = await waitPr(441, { ...d, head: NEW });
	expect(out.head).toBe(NEW);
	expect(d.calls).toBe(1);
	expect(JSON.parse(readFileSync(join(d.dir, 'maia-pr-441.json'), 'utf8')).checks.head).toBe(NEW);
});

test("a PR into main is not settled before the judge's check reports", async () => {
	const { waitPr } = await import('../scripts/wait-pr');
	const d = deps([
		// The plan is done and the measure jobs are not queued yet: nothing pending, no judge.
		checks(NEW, { passed: ['gates / plan', 'ci', 'e2e'] }),
		checks(NEW, { passed: ['gates / plan', 'ci', 'e2e', 'gates / gates'], failed: ['maia judge'] })
	]);
	const out = await waitPr(441, { ...d, head: NEW });
	expect(out.failed).toEqual(['maia judge']);
	expect(d.calls).toBe(2);
});

test('the command line waits for the local HEAD of the PR branch, read from the head commit', async () => {
	const src = readFileSync('scripts/wait-pr.ts', 'utf8');
	expect(src).toMatch(/rev-parse/);
	// I-319: live's snapshot names the head commit and the base the wait settles on.
	const { fromSnapshot } = await import('../scripts/wait-pr');
	const facts = { conflict: false, review: false, queued: false, base: 'main' };
	const c = fromSnapshot({
		head_sha: NEW,
		facts: { ...facts, checks: [{ name: 'maia judge', state: 'running' }] }
	});
	expect(c).toMatchObject({ state: 'OPEN', head: NEW, base: 'main', pending: ['maia judge'] });
});
