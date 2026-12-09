// I-90: the revert job works. scripts/revert-pr.ts called a must() that did not exist, so the
// I-22 job threw a ReferenceError on every red main and no revert PR was ever opened. The job
// now runs here end to end: a real git repository, the guilty commit from its GUILTY_*
// variables, and a stand-in gh that records the push, the PR and the auto-merge. v2 (I-202): the
// branch is named by the commit (revert/pr-N), never by the intent.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tools } from '../scripts/gh';
import { type Gh, reportOf, revertFromEnv } from '../scripts/revert-pr';

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A repository whose last commit is the guilty one. */
function repo() {
	const dir = mkdtempSync(join(tmpdir(), 'maia-revert-'));
	dirs.push(dir);
	const git = tools(dir).must;
	git(['git', 'init', '-q', '-b', 'main']);
	git(['git', 'config', 'user.email', 'gate@maia.city']);
	git(['git', 'config', 'user.name', 'gate']);
	writeFileSync(join(dir, 'a.txt'), 'one\n');
	git(['git', 'add', '.']);
	git(['git', 'commit', '-qm', 'Base']);
	writeFileSync(join(dir, 'a.txt'), 'two\n');
	git(['git', 'commit', '-qam', 'Breaks main (#12)']);
	return { dir, guilty: git(['git', 'rev-parse', 'HEAD']) };
}

/** The real git for everything local; pushes and gh calls are recorded instead. */
function standIn(dir: string, opts: { branchExists?: boolean } = {}) {
	const real = tools(dir);
	const calls: string[][] = [];
	const gh: Gh = {
		must: (cmd) => {
			if (cmd[0] === 'gh' || cmd[1] === 'push') return (calls.push(cmd), '');
			return real.must(cmd);
		},
		branchExists: async () => opts.branchExists ?? false,
		openPr: async (o) => (calls.push(['open', o.head, o.base, o.title]), 77)
	};
	return { gh, calls, git: real.must };
}

const envOf = (vars: Record<string, string>) => (k: string) => vars[k] ?? '';

test('a red main gets its revert PR, pushed and set to merge itself', async () => {
	const { dir, guilty } = repo();
	const { gh, calls, git } = standIn(dir);
	const env = envOf({
		GUILTY_SHA: guilty,
		GUILTY_SUBJECT: 'Breaks main (#12)',
		GUILTY_PR: '12',
		GUILTY_INTENT: 'I-9',
		GUILTY_GATES: 'G-1,G-2'
	});
	const r = await revertFromEnv(dir, env, gh);
	expect(r).toEqual({ pr: 77 });
	expect(calls).toEqual([
		['git', 'push', 'origin', 'revert/pr-12'],
		['open', 'revert/pr-12', 'main', 'Revert "Breaks main (#12)"'],
		['gh', 'pr', 'merge', '77', '--auto', '--squash']
	]);
	expect(git(['git', 'show', 'revert/pr-12:a.txt'])).toBe('one');
	expect(git(['git', 'log', '-1', '--format=%B', 'revert/pr-12'])).toContain(
		`This reverts commit ${guilty}`
	);
	expect(reportOf(r)).toBe('Opened revert PR #77 with auto-merge');
});

test('an existing revert branch is a warning, not a crash', async () => {
	const { dir, guilty } = repo();
	const { gh, calls } = standIn(dir, { branchExists: true });
	const r = await revertFromEnv(
		dir,
		envOf({ GUILTY_SHA: guilty, GUILTY_SUBJECT: 'Breaks main (#12)', GUILTY_PR: '12' }),
		gh
	);
	expect(r).toEqual({ skipped: 'branch_exists' });
	expect(calls).toEqual([]);
	expect(reportOf(r)).toBe('::warning::No revert PR: branch_exists');
});

test('the job runs this function, and scripts are typechecked', async () => {
	const job = await Bun.file('scripts/revert-pr.ts').text();
	expect(job).toMatch(/revertFromEnv\(dir, \(k\) => process\.env\[k\] \?\? '', tools\(dir\)\)/);
	const pkg = await Bun.file('package.json').json();
	expect(pkg.scripts.typecheck).toContain('tsc -p scripts/tsconfig.json');
});
