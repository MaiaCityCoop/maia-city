// G (I-269) scripts/pr.ts returns as soon as the PR is open, in a cloud worker too. Seen
// 2026-12-10: the I-256 and I-257 workers ran pr.ts, the open-pr workflow opened their PRs within
// seconds, and pr.ts was killed by a 300 s timeout anyway. In a cloud sandbox GitHub's GraphQL is
// refused (HTTP 403), `gh pr list` is GraphQL, and the old wait read that refusal as "not open
// yet" for about 10 minutes. Now pr.ts finds the PR through REST, naming the repository; the wait
// ends on the first answer that shows the PR ready, and a refused gh call fails at once.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { CI_REPOSITORY } from '../api/ci';
import { REPO } from '../scripts/gh';
import { dispatchArgs, waitForPr } from '../scripts/pr';

type Answer = { code?: number; out?: string; err?: string };

function fakeGh(answers: Answer[]) {
	const calls: string[][] = [];
	const sh = (cmd: string[]) => {
		calls.push(cmd);
		const a = answers[Math.min(calls.length - 1, answers.length - 1)];
		return { code: a.code ?? 0, out: a.out ?? '', err: a.err ?? '' };
	};
	return { sh, calls };
}
const slept: number[] = [];
const sleep = async (ms: number) => void slept.push(ms);
const pull = (number: number, draft: boolean) => JSON.stringify([{ number, draft }]);

test('the wait ends on the first answer that shows the PR ready', async () => {
	slept.length = 0;
	const gh = fakeGh([{ out: '[]' }, { out: pull(580, true) }, { out: pull(580, false) }]);
	const url = await waitForPr(gh.sh, { branch: 'avenMAIA/i-269', sleep });
	expect(url).toBe(`https://github.com/${REPO}/pull/580`);
	expect(gh.calls).toHaveLength(3);
	// Within a minute of the PR opening: no wait longer than 30 s between looks.
	expect(Math.max(...slept)).toBeLessThanOrEqual(30_000);
});

test('the PR is found through REST, naming the repository, never GraphQL', async () => {
	const gh = fakeGh([{ out: pull(7, false) }]);
	await waitForPr(gh.sh, { branch: 'avenMAIA/i-269', sleep });
	const [owner] = REPO.split('/');
	expect(gh.calls[0].slice(0, 2)).toEqual(['gh', 'api']);
	expect(gh.calls[0].join(' ')).toContain(
		`repos/${REPO}/pulls?head=${owner}:avenMAIA/i-269&state=open`
	);
});

test('a refused gh call fails at once with what GitHub said', async () => {
	const gh = fakeGh([{ code: 1, err: 'HTTP 403: GitHub GraphQL is not available' }]);
	await expect(waitForPr(gh.sh, { branch: 'avenMAIA/i-269', sleep })).rejects.toThrow(/HTTP 403/);
	expect(gh.calls).toHaveLength(1);
});

test('a PR that never shows ends with a clear error, not a hang', async () => {
	const gh = fakeGh([{ out: '[]' }]);
	await expect(waitForPr(gh.sh, { branch: 'avenMAIA/i-269', sleep })).rejects.toThrow(
		/no ready PR from avenMAIA\/i-269/
	);
	expect(gh.calls.length).toBeLessThanOrEqual(12);
});

test('every gh call in pr.ts names the repository', () => {
	expect(REPO).toBe(CI_REPOSITORY);
	const args = dispatchArgs({ branch: 'aven/i-269-x', title: 'T (I-269)', body: 'B' });
	expect(args.slice(args.indexOf('--repo'), args.indexOf('--repo') + 2)).toEqual(['--repo', REPO]);
	const src = readFileSync('scripts/pr.ts', 'utf8');
	expect(src).not.toMatch(/openPrOf|'pr',\s*'(list|view)'/);
});
