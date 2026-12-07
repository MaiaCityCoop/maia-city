// G (I-56) The pipeline promotes itself up to Proposal. When the gate run of a main push is green,
// main's tested commit goes to next by itself. Live moves only when a person has signed the
// release (I-11): a 'release-signed' dispatch names the signed next commit, and exactly that commit
// goes to live. v2: next and live take changes only through pull requests (repository rules,
// GH013), so the promoter opens a PR from a branch pointing at exactly the named commit and turns
// on auto-merge with a merge commit, whose second parent is that commit (the train, I-24). Never
// twice, a conflict left alone. A workflow does it with the App token, from main's own files only.
import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const git = (dir: string, ...args: string[]) => {
	const p = Bun.spawnSync(['git', ...args], {
		cwd: dir,
		env: {
			PATH: process.env.PATH ?? '',
			HOME: dir,
			GIT_AUTHOR_NAME: 't',
			GIT_AUTHOR_EMAIL: 't@t',
			GIT_COMMITTER_NAME: 't',
			GIT_COMMITTER_EMAIL: 't@t'
		}
	});
	if (p.exitCode !== 0) throw new Error(p.stderr.toString());
	return p.stdout.toString().trim();
};
const commit = (dir: string, file: string, body: string, msg: string) => {
	writeFileSync(join(dir, file), body);
	git(dir, 'add', '.');
	git(dir, 'commit', '-qm', msg);
	return git(dir, 'rev-parse', 'HEAD');
};

/** main: Start, A (#1), B (#2); next and live branched at Start; tested = A. */
function repo() {
	const dir = mkdtempSync(join(tmpdir(), 'maia-promote-'));
	git(dir, 'init', '-q', '-b', 'main');
	commit(dir, 'a.txt', '0', 'Start');
	git(dir, 'branch', 'next');
	git(dir, 'branch', 'live');
	const a = commit(dir, 'a.txt', '1', 'A (#1)');
	const b = commit(dir, 'b.txt', '1', 'B (#2)');
	return { dir, a, b };
}

type Call = { op: string; arg: unknown };
function forge(dir: string, existing: string[] = []) {
	const calls: Call[] = [];
	return {
		calls,
		branchExists: async (b: string) => existing.includes(b),
		pushBranch: async (branch: string, sha: string) => {
			git(dir, 'branch', '-f', branch, sha);
			calls.push({ op: 'pushBranch', arg: { branch, sha } });
		},
		openPr: async (o: { head: string; base: string; title: string; body: string }) => {
			calls.push({ op: 'openPr', arg: o });
			return 77;
		},
		autoMerge: async (pr: number, method: string) =>
			void calls.push({ op: 'autoMerge', arg: { pr, method } })
	};
}

test('a green main run opens a PR into next from exactly the tested commit, merging itself', async () => {
	const { promote } = await import('../scripts/promote');
	const { dir, a } = repo();
	const f = forge(dir);
	const r = await promote({ dir, from: 'main', to: 'next', sha: a, forge: f });
	expect(r).toEqual({ pr: 77 });
	const push = f.calls.find((c) => c.op === 'pushBranch')!.arg as { branch: string; sha: string };
	expect(push.sha).toBe(a);
	expect(push.branch).toBe(`promote/next-${a.slice(0, 7)}`);
	const pr = f.calls.find((c) => c.op === 'openPr')!.arg as {
		head: string;
		base: string;
		title: string;
	};
	expect([pr.head, pr.base]).toEqual([push.branch, 'next']);
	expect(pr.title).toContain(a.slice(0, 7));
	// A merge commit keeps the train: its second parent is the tested commit.
	expect(f.calls.find((c) => c.op === 'autoMerge')!.arg).toEqual({ pr: 77, method: 'merge' });
	// Nothing is pushed to next itself.
	expect(git(dir, 'rev-parse', 'next')).toBe(git(dir, 'rev-parse', 'main~2'));
});

test('never twice: already on next, or a promotion PR already open', async () => {
	const { promote } = await import('../scripts/promote');
	const { dir, a } = repo();
	git(dir, 'checkout', '-q', 'next');
	git(dir, 'merge', '-q', '--no-ff', '-m', 'Promote A', a);
	git(dir, 'checkout', '-q', 'main');
	const f = forge(dir);
	expect(await promote({ dir, from: 'main', to: 'next', sha: a, forge: f })).toEqual({
		skipped: 'up_to_date'
	});
	const { dir: d2, a: a2 } = repo();
	const open = forge(d2, [`promote/next-${a2.slice(0, 7)}`]);
	expect(await promote({ dir: d2, from: 'main', to: 'next', sha: a2, forge: open })).toEqual({
		skipped: 'open'
	});
	expect(open.calls).toEqual([]);
});

test('a signed next commit goes to live the same way', async () => {
	const { promote } = await import('../scripts/promote');
	const { dir, a } = repo();
	const f = forge(dir);
	expect(await promote({ dir, from: 'next', to: 'live', sha: a, forge: f })).toEqual({ pr: 77 });
	const pr = f.calls.find((c) => c.op === 'openPr')!.arg as { base: string };
	expect(pr.base).toBe('live');
});

test('a conflicting promotion is left to a person: no branch, no PR, a clean tree', async () => {
	const { promote } = await import('../scripts/promote');
	const { dir, a } = repo();
	git(dir, 'checkout', '-q', 'next');
	commit(dir, 'a.txt', 'hotfix', 'Hotfix on next');
	git(dir, 'checkout', '-q', 'main');
	const f = forge(dir);
	expect(await promote({ dir, from: 'main', to: 'next', sha: a, forge: f })).toEqual({
		skipped: 'conflict'
	});
	expect(f.calls).toEqual([]);
	expect(git(dir, 'status', '--porcelain')).toBe('');
});

type Step = {
	uses?: string;
	run?: string;
	with?: Record<string, unknown>;
	env?: Record<string, unknown>;
};
type Job = { if?: string; steps: Step[]; concurrency?: unknown };

test('next follows green main runs by itself; live only a signed release; PRs, never pushes', () => {
	const wf = Bun.YAML.parse(readFileSync('.github/workflows/promote.yml', 'utf8')) as {
		on: {
			workflow_run?: { workflows: string[]; types: string[]; branches?: string[] };
			repository_dispatch?: { types: string[] };
		};
		jobs: Record<string, Job>;
	};
	expect(wf.on.workflow_run?.workflows).toContain('Gates');
	expect(wf.on.workflow_run?.branches).toEqual(['main']);
	expect(wf.on.repository_dispatch?.types).toEqual(['release-signed']);
	const jobs = Object.values(wf.jobs);
	const toNext = jobs.filter((j) => JSON.stringify(j).includes('"TO":"next"'));
	const toLive = jobs.filter((j) => JSON.stringify(j).includes('"TO":"live"'));
	expect(toNext.length).toBe(1);
	expect(toLive.length).toBe(1);
	expect(toNext[0].if ?? '').toContain("conclusion == 'success'");
	expect(toLive[0].if ?? '').toContain("github.event_name == 'repository_dispatch'");
	const text = JSON.stringify(wf.jobs);
	expect(text).toContain('workflow_run.head_sha');
	expect(text).toContain('client_payload.sha');
	expect(text).toContain('create-github-app-token');
	expect(text).toContain('scripts/promote-run.ts');
	for (const j of jobs)
		for (const s of j.steps.filter((s) => s.uses?.startsWith('actions/checkout')))
			expect(s.with?.ref).toBe('main');
	expect(text).not.toMatch(/bun (install|test)/);
	const run =
		readFileSync('scripts/promote-run.ts', 'utf8') + readFileSync('scripts/gh.ts', 'utf8');
	expect(run).toMatch(/'gh',\s*'pr',\s*'create'/);
	expect(run).toMatch(/'--auto'/);
	expect(run).not.toMatch(/`\$\{branch\}:\$\{branch\}`/);
});
