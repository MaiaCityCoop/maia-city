// I-163: a promotion PR whose checks are already green merges at once. 2026-12-08: promote PR #378
// (next to live) was opened at 16:43:30 on a commit whose checks had all finished at 16:38;
// 'gh pr merge --auto' was accepted at 16:43:32 while GitHub still computed the PR's state, and
// auto-merge never fired, because no check finished after it. It merged only when a person
// re-armed it at 16:54. Now the promote step reads the merge state first (waiting out UNKNOWN)
// and merges a mergeable PR directly, using auto-merge only while checks are pending; and the
// reconcile pass lands a promotion that is mergeable but still open after two minutes.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import { landPr, mergeState } from '../scripts/gh';
import { reconcile, STUCK_MS, type Facts } from '../api/reconcile';

/** A stand-in for gh: each command takes the next answer of the first rule that matches. */
function fakeGh(
	rules: { match: RegExp; answers: { code?: number; out?: string; err?: string }[] }[]
) {
	const calls: string[][] = [];
	const sh = (cmd: string[]) => {
		calls.push(cmd);
		const r = rules.find((x) => x.match.test(cmd.join(' ')));
		const a = (r && (r.answers.length > 1 ? r.answers.shift() : r.answers[0])) ?? {};
		return { code: a.code ?? 0, out: a.out ?? '', err: a.err ?? '' };
	};
	return { calls, sh };
}
const noWait = { sleep: async () => {} };
const merges = (calls: string[][]) => calls.filter((c) => c[2] === 'merge');

test('a promotion whose checks are already green merges at once, without auto-merge', async () => {
	const gh = fakeGh([{ match: /pr view/, answers: [{ out: 'CLEAN' }] }]);
	expect(await landPr(gh.sh, 378, noWait)).toBe('merged');
	expect(merges(gh.calls)).toEqual([['gh', 'pr', 'merge', '378', '--merge', '--delete-branch']]);
});

test('a just-opened PR whose state GitHub still computes is waited out, then merged', async () => {
	const gh = fakeGh([
		{ match: /pr view/, answers: [{ out: 'UNKNOWN' }, { out: 'UNKNOWN' }, { out: 'CLEAN' }] }
	]);
	expect(await landPr(gh.sh, 378, noWait)).toBe('merged');
	expect(gh.calls.filter((c) => c[2] === 'view')).toHaveLength(3);
	expect(merges(gh.calls).flat()).not.toContain('--auto');
});

test('a promotion still waiting on checks gets auto-merge with a merge commit', async () => {
	const gh = fakeGh([{ match: /pr view/, answers: [{ out: 'BLOCKED' }] }]);
	expect(await landPr(gh.sh, 378, noWait)).toBe('auto');
	expect(merges(gh.calls)).toEqual([
		['gh', 'pr', 'merge', '378', '--auto', '--merge', '--delete-branch']
	]);
});

test('when GitHub cannot say, it falls back to auto-merge as before', async () => {
	expect(await mergeState(fakeGh([{ match: /pr view/, answers: [{ code: 1 }] }]).sh, 1)).toBeNull();
	const unknown = fakeGh([{ match: /pr view/, answers: [{ out: 'UNKNOWN' }] }]);
	expect(await mergeState(unknown.sh, 1, noWait)).toBeNull();
	expect(await landPr(unknown.sh, 378, noWait)).toBe('auto');
});

const MIN = 60_000;
const now = 1_000 * MIN;
const facts = (pr: Partial<Facts['prs'][number]>): Facts => ({
	now,
	branches: [],
	runs: [],
	served: [],
	prs: [
		{
			number: 378,
			sha: 'a'.repeat(40),
			at: now,
			base: 'live',
			head: 'promote/live-0f378d3',
			state: 'CLEAN',
			opened: now - STUCK_MS - 1,
			...pr
		}
	]
});
const opts = { graceMs: 10 * MIN, hungMs: 45 * MIN };

test('the reconcile watchdog lands a green promotion left open for over two minutes', () => {
	expect(STUCK_MS).toBe(2 * MIN);
	expect(reconcile(facts({}), opts)).toEqual([{ do: 'land', pr: 378 }]);
	expect(reconcile(facts({ base: 'next', head: 'promote/next-abc1234' }), opts)).toEqual([
		{ do: 'land', pr: 378 }
	]);
});

test('it leaves a fresh, pending or non-promotion PR alone', () => {
	expect(reconcile(facts({ opened: now - MIN }), opts)).toEqual([]);
	expect(reconcile(facts({ state: 'BLOCKED' }), opts)).toEqual([]);
	expect(reconcile(facts({ state: 'DIRTY' }), opts)).toEqual([]);
	expect(reconcile(facts({ head: 'aven/some-work', base: 'next' }), opts)).toEqual([]);
});

test('both the promote step and the watchdog land through the one merge step', () => {
	expect(readFileSync('scripts/promote-run.ts', 'utf8')).toMatch(/landPr\(/);
	// I-319: the watchdog is live's healing pass: it reads each PR's merge state with the one PR
	// snapshot and lands a green promotion as a merge commit, through live's one merge (I-321).
	expect(readFileSync('api/forge.ts', 'utf8')).toMatch(/mergeStateStatus/);
	expect(readFileSync('api/forge-pipeline.ts', 'utf8')).toMatch(
		/do === 'land'[\s\S]*mergePr\([^)]*method: 'merge'/
	);
	expect(readFileSync('api/forge-http.ts', 'utf8')).toMatch(/merge_method: how\.method/);
});
