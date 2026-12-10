// G (I-323) A worker's pre-push gate check measures the PR's exact tree, or nothing. Since 09:30 on
// 2026-12-10 only 56% of PRs passed their first judge run (44 merges, 0.59 fix rounds each),
// although workers ran `bun run gates:changed` first: it measured the workspace, and the judge
// measures the PR's merge ref (the head merged into main as main is then). A branch behind main
// (I-308's fix round: main had added /jobs/watch) or files never committed gave a local green on
// code the judge never saw, and a check left at exit 3 ('not measured') was pushed anyway (I-316:
// 34 gates). Now gates:changed fetches main and refuses, before measuring anything, a workspace
// that is not its own HEAD or whose HEAD does not hold main's tip (exit 4, saying why), and the
// worker commits and merges main first and pushes only on exit 0.
import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'pre-push-tree-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const sh = (cwd: string, ...args: string[]) => {
	const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
	if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
	return r.stdout.trim();
};
const commit = (cwd: string, file: string, text: string) => {
	writeFileSync(join(cwd, file), text);
	sh(cwd, 'add', file);
	sh(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', file);
};

/** A bare origin with main, and a clone on a branch made from it. */
function repo(name: string) {
	const origin = join(root, `${name}.git`);
	const seed = join(root, `${name}-seed`);
	const ws = join(root, name);
	spawnSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
	spawnSync('git', ['init', '-q', '-b', 'main', seed]);
	commit(seed, 'a.txt', 'a\n');
	sh(seed, 'remote', 'add', 'origin', origin);
	sh(seed, 'push', '-q', 'origin', 'main');
	spawnSync('git', ['clone', '-q', origin, ws]);
	sh(ws, 'checkout', '-qb', 'avenMAIA/i-1');
	commit(ws, 'b.txt', 'b\n');
	return { seed, ws };
}

test("a committed branch that holds main's tip is the PR's tree", async () => {
	const { prTree } = await import('../scripts/pr-tree');
	const { ws } = repo('clean');
	const t = prTree(ws);
	expect(t.problems).toEqual([]);
	expect(t.head).toBe(sh(ws, 'rev-parse', 'HEAD'));
	expect(t.main).toBe(sh(ws, 'rev-parse', 'origin/main'));
});

test('uncommitted or untracked files are not the PR tree', async () => {
	const { prTree } = await import('../scripts/pr-tree');
	const { ws } = repo('dirty');
	writeFileSync(join(ws, 'b.txt'), 'changed\n');
	writeFileSync(join(ws, 'new.ts'), 'never pushed\n');
	const t = prTree(ws);
	expect(t.problems).toHaveLength(1);
	expect(t.problems[0]).toMatch(/2 uncommitted or untracked files \(b\.txt, new\.ts\)/);
});

test('a branch behind main is not the PR tree, even when its own origin/main is stale', async () => {
	const { prTree } = await import('../scripts/pr-tree');
	const { seed, ws } = repo('behind');
	commit(seed, 'c.txt', 'main moved\n');
	sh(seed, 'push', '-q', 'origin', 'main');
	const moved = sh(seed, 'rev-parse', 'HEAD');
	const t = prTree(ws);
	expect(t.main).toBe(moved);
	expect(t.problems).toEqual([expect.stringContaining(`main moved to ${moved.slice(0, 7)}`)]);
	// Merging main makes it the PR's tree again.
	sh(ws, '-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '-q', '--no-edit', 'origin/main');
	expect(prTree(ws).problems).toEqual([]);
});

test('gates:changed refuses a tree that is not the PR tree before it measures anything', () => {
	const { ws } = repo('refused');
	writeFileSync(join(ws, 'loose.ts'), 'x\n');
	const preview = {
		intent: 'I-1',
		columns: [
			'name',
			'runner',
			'path',
			'test',
			'rule',
			'tolerance',
			'baseline',
			'main',
			'def',
			'source'
		],
		gates: [['G-1', 'metric', 'gate.ts', null, '== 0', 0, null, 0, 'abcdefabcdef', 'abcdefabcdef']]
	};
	const file = join(root, 'preview.json');
	writeFileSync(file, JSON.stringify(preview));
	const r = spawnSync('bun', [resolve('scripts/gates-changed.ts'), file], {
		cwd: ws,
		encoding: 'utf8'
	});
	expect(r.status).toBe(4);
	expect(r.stdout).toContain("Not the PR's tree");
	expect(r.stdout).toContain('loose.ts');
	expect(r.stdout).not.toMatch(/Measuring|passed/);
});

test('a worker commits and merges main before the check, and pushes only on exit 0', () => {
	const worker = readFileSync('cloud/worker.md', 'utf8');
	const build = worker.slice(worker.indexOf('5. Build it'), worker.indexOf('6. Run'));
	expect(build).toMatch(/[Cc]ommit[^.]*merge\s+origin\/main/);
	expect(build).toMatch(/exit\s+0/i);
	expect(build).toMatch(/exit\s+3/i);
	expect(build).toMatch(/exit\s+4/i);
	const fix = worker.slice(worker.indexOf('6. Fix it on the branch'));
	expect(fix).toMatch(/exit\s+0/i);
});
