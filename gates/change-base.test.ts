// I-297: every gate that compares with main judges the change's own diff, from the main commit it
// was made on, as I-240's ratchets do. Seen 2026-12-10: G-156 (the maia mod's version) went red on
// five PRs that never touched mods/maia, because I-217 changed the mod on main meanwhile and the
// gate diffed the PR's merge ref against today's main. Runs the real G-156 file in throwaway
// repositories laid out as CI checks a PR out: its merge ref, shallow, with no main of its own.
import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const REPO = resolve(import.meta.dir, '..');
const ROOT = mkdtempSync(join(tmpdir(), 'maia-change-base-'));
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
/** An origin whose main holds the mod at 1.0.0 and a copy of the gate and its helper. */
function origin() {
	const dir = join(ROOT, `w${++n}`);
	mkdirSync(dir);
	git(dir, 'init', '-q', '-b', 'main');
	for (const f of ['gates/plugin-version.test.ts', 'scripts/change-base.ts'])
		cpSync(join(REPO, f), join(dir, f), { recursive: true });
	write(dir, 'mods/maia/.claude-plugin/plugin.json', manifest('1.0.0'));
	write(dir, 'mods/maia/hooks/brain.ts', '// brain\n');
	write(dir, 'app.ts', 'export {};\n');
	const base = commit(dir, 'main');
	return { dir, base };
}

/** A PR branch off `from` with the given edits, merged as GitHub's refs/pull/1/merge onto `onto`. */
function mergeRef(dir: string, from: string, onto: string, edits: Record<string, string>) {
	git(dir, 'checkout', '-q', '-b', 'pr', from);
	for (const [p, body] of Object.entries(edits)) write(dir, p, body);
	const head = commit(dir, 'pr');
	git(dir, 'checkout', '-q', '--detach', onto);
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
	// Only G-156's version rule: its other test is about which hooks the mod ships (I-279).
	const r = spawnSync('bun', ['test', './gates/plugin-version.test.ts', '-t', 'higher version'], {
		cwd: ws,
		encoding: 'utf8',
		env: ENV
	});
	return { pass: r.status === 0, log: `${r.stdout}${r.stderr}` };
}

const moveMainMod = (dir: string) => {
	write(dir, 'mods/maia/hooks/brain.ts', '// brain 2\n');
	write(dir, 'mods/maia/.claude-plugin/plugin.json', manifest('1.1.0'));
	return commit(dir, 'main changes the mod');
};

test('a PR that leaves the mod alone stays green when main changed the mod meanwhile', () => {
	const { dir, base } = origin();
	mergeRef(dir, base, base, { 'app.ts': 'export const x = 1;\n' });
	moveMainMod(dir);
	const r = judgeAsCi(dir);
	expect(r.pass, r.log).toBe(true);
});

test('a PR that changes the mod without a higher version is still red', () => {
	const { dir, base } = origin();
	mergeRef(dir, base, base, { 'mods/maia/hooks/brain.ts': '// mine\n' });
	moveMainMod(dir);
	const r = judgeAsCi(dir);
	expect(r.pass, r.log).toBe(false);
});

test('a PR that changes the mod with a higher version is green', () => {
	const { dir, base } = origin();
	mergeRef(dir, base, base, {
		'mods/maia/hooks/brain.ts': '// mine\n',
		'mods/maia/.claude-plugin/plugin.json': manifest('1.0.1')
	});
	const r = judgeAsCi(dir);
	expect(r.pass, r.log).toBe(true);
});

test('a local branch is measured from where it left main, not from where main is now', async () => {
	const { dir, base } = origin();
	git(dir, 'checkout', '-q', '-b', 'mine', base);
	write(dir, 'app.ts', 'export const y = 2;\n');
	commit(dir, 'mine');
	git(dir, 'checkout', '-q', 'main');
	moveMainMod(dir);
	git(dir, 'checkout', '-q', 'mine');
	git(dir, 'update-ref', 'refs/remotes/origin/main', 'main');
	const { changeBase } = await import('../scripts/change-base');
	expect(changeBase(dir)).toBe(base);
});
