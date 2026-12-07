// G (I-56) The pipeline promotes itself up to Proposal. When the gate run of a main push is green,
// main's tested commit is merged into next by itself. Live moves only when a person has signed the
// release (I-11): a 'release-signed' dispatch names the signed next commit, and exactly that commit
// is merged into live. Always the named commit, as a merge whose second parent it is (the train,
// I-24), never twice, and a conflict is left alone. A workflow does it with the App token, from
// main's own files only.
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

/** main: Start, A (#1), B (#2); next branched at Start; tested = A (B came after the green run). */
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

test('a green main run merges exactly the tested commit into next', async () => {
	const { promote } = await import('../scripts/promote');
	const { trainRange } = await import('../scripts/train');
	const { dir, a, b } = repo();
	const pushed: string[] = [];
	const r = await promote({
		dir,
		from: 'main',
		to: 'next',
		sha: a,
		push: async (br) => void pushed.push(br)
	});
	expect('merged' in r).toBe(true);
	expect(pushed).toEqual(['next']);
	expect(git(dir, 'rev-parse', 'next^2')).toBe(a);
	expect(git(dir, 'log', '-1', '--format=%s', 'next')).toContain(a.slice(0, 7));
	const range = trainRange(dir, 'next');
	expect(range?.bad).toBe(a);
});

test('B is not on next until its own run is green', async () => {
	const { promote } = await import('../scripts/promote');
	const { dir, a, b } = repo();
	await promote({ dir, from: 'main', to: 'next', sha: a, push: async () => {} });
	const contains = Bun.spawnSync(['git', 'merge-base', '--is-ancestor', b, 'next'], { cwd: dir });
	expect(contains.exitCode).not.toBe(0);
});

test('never twice, and next moves on to live the same way', async () => {
	const { promote } = await import('../scripts/promote');
	const { dir, a } = repo();
	const push = async () => {};
	const first = await promote({ dir, from: 'main', to: 'next', sha: a, push });
	expect(await promote({ dir, from: 'main', to: 'next', sha: a, push })).toEqual({
		skipped: 'up_to_date'
	});
	const nextTip = (first as { merged: string }).merged;
	const live = await promote({ dir, from: 'next', to: 'live', sha: nextTip, push });
	expect('merged' in live).toBe(true);
	expect(git(dir, 'rev-parse', 'live^2')).toBe(nextTip);
});

test('a conflicting promotion is left to a person with a clean tree', async () => {
	const { promote } = await import('../scripts/promote');
	const { dir, a } = repo();
	git(dir, 'checkout', '-q', 'next');
	commit(dir, 'a.txt', 'hotfix', 'Hotfix on next');
	git(dir, 'checkout', '-q', 'main');
	const pushed: string[] = [];
	const r = await promote({
		dir,
		from: 'main',
		to: 'next',
		sha: a,
		push: async (br) => void pushed.push(br)
	});
	expect(r).toEqual({ skipped: 'conflict' });
	expect(pushed).toEqual([]);
	expect(git(dir, 'status', '--porcelain')).toBe('');
});

type Step = {
	uses?: string;
	run?: string;
	with?: Record<string, unknown>;
	env?: Record<string, unknown>;
};
type Job = { if?: string; steps: Step[]; concurrency?: unknown };

test('next follows green main runs by itself; live only a signed release', () => {
	const wf = Bun.YAML.parse(readFileSync('.github/workflows/promote.yml', 'utf8')) as {
		on: {
			workflow_run?: { workflows: string[]; types: string[]; branches?: string[] };
			repository_dispatch?: { types: string[] };
		};
		jobs: Record<string, Job>;
	};
	expect(wf.on.workflow_run?.workflows).toContain('Gates');
	expect(wf.on.workflow_run?.types).toContain('completed');
	expect(wf.on.workflow_run?.branches).toEqual(['main']);
	expect(wf.on.repository_dispatch?.types).toEqual(['release-signed']);
	const jobs = Object.values(wf.jobs);
	const toNext = jobs.filter((j) => JSON.stringify(j).includes('"TO":"next"'));
	const toLive = jobs.filter((j) => JSON.stringify(j).includes('"TO":"live"'));
	expect(toNext.length).toBe(1);
	expect(toLive.length).toBe(1);
	expect(toNext[0].if ?? '').toContain("conclusion == 'success'");
	expect(toNext[0].if ?? '').toContain("head_branch == 'main'");
	expect(toLive[0].if ?? '').toContain("github.event_name == 'repository_dispatch'");
	expect(toLive[0].if ?? '').not.toContain('workflow_run');
	const text = JSON.stringify(wf.jobs);
	expect(text).toContain('workflow_run.head_sha');
	expect(text).toContain('client_payload.sha');
	expect(text).toContain('create-github-app-token');
	expect(text).toContain('scripts/promote-run.ts');
	for (const j of jobs)
		for (const s of j.steps.filter((s) => s.uses?.startsWith('actions/checkout')))
			expect(s.with?.ref).toBe('main');
	expect(text).not.toMatch(/bun (install|test)/);
});
