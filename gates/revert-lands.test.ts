// I-301: a revert can always land. Seen 2026-12-10: main went red at #609, the pipeline opened its
// revert (#634), and G-156 (a maia mod change needs a higher version) held it, because undoing a
// mod change lowers the version. The revert was closed and main was fixed forward instead. A
// change that is the exact inverse of a commit main holds (scripts/change-base.ts revertedBy) is
// not held by a rule that only allows moving forward; anything else named a revert still is.
// Runs the real G-156 file in throwaway repositories laid out as CI checks a PR out: its merge
// ref, shallow, with no main of its own.
import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const REPO = resolve(import.meta.dir, '..');
const ROOT = mkdtempSync(join(tmpdir(), 'maia-revert-lands-'));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const ENV = {
	PATH: process.env.PATH ?? '',
	HOME: ROOT,
	GIT_AUTHOR_NAME: 't',
	GIT_AUTHOR_EMAIL: 't@t',
	GIT_COMMITTER_NAME: 't',
	GIT_COMMITTER_EMAIL: 't@t',
	GIT_CONFIG_NOSYSTEM: '1'
};
const git = (cwd: string, ...args: string[]) => {
	const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: ENV });
	if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
	return r.stdout.trim();
};
const write = (dir: string, path: string, body: string) => {
	mkdirSync(dirname(join(dir, path)), { recursive: true });
	writeFileSync(join(dir, path), body);
};
const commit = (dir: string, msg: string) => {
	git(dir, 'add', '-A');
	git(dir, 'commit', '-q', '-m', msg);
	return git(dir, 'rev-parse', 'HEAD');
};
const manifest = (v: string) => JSON.stringify({ name: 'maia', version: v });

let n = 0;
/**
 * An origin whose main holds the mod at 1.0.0, then a merged change that raises it to 1.1.0 with
 * new hooks (the commit a red main blames), then an unrelated change on top.
 */
function origin() {
	const dir = join(ROOT, `w${++n}`);
	mkdirSync(dir);
	git(dir, 'init', '-q', '-b', 'main');
	for (const f of ['gates/plugin-version.test.ts', 'scripts/change-base.ts'])
		cpSync(join(REPO, f), join(dir, f), { recursive: true });
	write(dir, 'mods/maia/.claude-plugin/plugin.json', manifest('1.0.0'));
	write(dir, 'mods/maia/hooks/brain.ts', '// brain\n');
	write(dir, 'app.ts', 'export {};\n');
	commit(dir, 'main');
	write(dir, 'mods/maia/hooks/brain.ts', '// brain 2\n');
	write(dir, 'mods/maia/.claude-plugin/plugin.json', manifest('1.1.0'));
	const guilty = commit(dir, 'The mod changes (#9)');
	write(dir, 'app.ts', 'export const later = 1;\n');
	commit(dir, 'Something else (#10)');
	return { dir, guilty };
}

/** The revert branch as the pipeline makes it: `git revert` of the commit on main's tip. */
function revertBranch(dir: string, sha: string, extra: Record<string, string> = {}) {
	git(dir, 'checkout', '-q', '-b', 'revert/pr-9', 'main');
	git(dir, 'revert', '--no-edit', sha);
	if (Object.keys(extra).length) {
		for (const [p, body] of Object.entries(extra)) write(dir, p, body);
		git(dir, 'add', '-A');
		git(dir, 'commit', '-q', '--amend', '--no-edit');
	}
	return git(dir, 'rev-parse', 'HEAD');
}

/** GitHub's refs/pull/1/merge: the head merged onto main's tip. */
function mergeRef(dir: string, head: string) {
	git(dir, 'checkout', '-q', '--detach', 'main');
	git(dir, 'merge', '-q', '--no-ff', '-m', 'merge', head);
	git(dir, 'update-ref', 'refs/pull/1/merge', 'HEAD');
	git(dir, 'checkout', '-q', 'main');
}

/** Checks the merge ref out as actions/checkout does: one commit deep, no main, then runs G-156. */
function judgeAsCi(dir: string) {
	const ws = join(ROOT, `ws${n}`);
	mkdirSync(ws);
	git(ws, 'init', '-q');
	git(ws, 'remote', 'add', 'origin', `file://${dir}`);
	git(ws, 'fetch', '-q', '--no-tags', '--depth=1', 'origin', 'refs/pull/1/merge');
	git(ws, 'checkout', '-q', '--detach', 'FETCH_HEAD');
	const r = spawnSync('bun', ['test', './gates/plugin-version.test.ts', '-t', 'higher version'], {
		cwd: ws,
		encoding: 'utf8',
		env: ENV
	});
	return { pass: r.status === 0, log: `${r.stdout}${r.stderr}` };
}

test("the pipeline's revert of a merged mod change lands, though it lowers the version", () => {
	const { dir, guilty } = origin();
	mergeRef(dir, revertBranch(dir, guilty));
	const r = judgeAsCi(dir);
	expect(r.pass, r.log).toBe(true);
});

test('a revert that also changes something else is held like any change', () => {
	const { dir, guilty } = origin();
	mergeRef(dir, revertBranch(dir, guilty, { 'mods/maia/hooks/brain.ts': '// brain, mine\n' }));
	const r = judgeAsCi(dir);
	expect(r.pass, r.log).toBe(false);
});

test('naming a commit main never held as reverted earns nothing', () => {
	const { dir } = origin();
	// A side commit whose result matches main's mod, from a state main never had.
	git(dir, 'checkout', '-q', '-b', 'side', 'main');
	write(dir, 'mods/maia/hooks/brain.ts', '// anything\n');
	write(dir, 'mods/maia/.claude-plugin/plugin.json', manifest('0.1.0'));
	commit(dir, 'side');
	write(dir, 'mods/maia/hooks/brain.ts', '// brain 2\n');
	write(dir, 'mods/maia/.claude-plugin/plugin.json', manifest('1.1.0'));
	const forged = commit(dir, 'forged');
	git(dir, 'checkout', '-q', 'main');
	mergeRef(dir, revertBranch(dir, forged));
	const r = judgeAsCi(dir);
	expect(r.pass, r.log).toBe(false);
});
