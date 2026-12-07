// I-50: resources hold only files and links (blobs, URLs, other intents). Commits, PRs, branches
// and repo paths are fields where they belong (a verdict's commit_sha, an intent's pr_number,
// branch and merge_sha), so nothing creates resource rows for them any more: not the judge on a
// PR verdict, not the maia mod on gh pr create, not resource.add or trace.append. Rows made
// before stay readable (Samuel: no deletion without his OK).
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input?: object) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
const admin: User = { id: 'u-res', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-res-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, admin);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
});
afterAll(() => stop());

const count = async () => (await run('resource.library')).length as number;

test('resource.add takes no commit, PR, branch or path, and no locator', async () => {
	const i = await run('intent.create', { title: 'Files and links only' });
	for (const r of [
		{ kind: 'commit', title: 'Fix', locator: 'abc1234' },
		{ kind: 'pr', title: 'PR #7', locator: '7' },
		{ kind: 'branch', title: 'Branch', locator: 'aven/x' },
		{ kind: 'path', title: 'Migration', locator: 'db/migrations/env/0002_intents.sql' },
		{ kind: 'file', title: 'A repo file', locator: 'api/judge.ts' }
	])
		await expect(run('resource.add', { intent: i.id, ...r })).rejects.toThrow();
	expect(await count()).toBe(0);
});

test('trace.append takes no commit resource either', async () => {
	const i = await run('intent.create', { title: 'Trace without git rows' });
	await expect(
		run('trace.append', {
			intent: i.id,
			kind: 'tested',
			title: 'Measured',
			resources: [{ kind: 'commit', title: 'Measured commit', locator: 'a'.repeat(40) }]
		})
	).rejects.toThrow();
	expect(await count()).toBe(0);
});

test('files, links and intents are still resources', async () => {
	const i = await run('intent.create', { title: 'Keeps its links' });
	const other = await run('intent.create', { title: 'Related' });
	const { hash } = await run('blob.put', { base64: Buffer.from('hi').toString('base64') });
	await run('resource.add', { intent: i.id, kind: 'file', title: 'notes.txt', blob_hash: hash });
	await run('resource.add', {
		intent: i.id,
		kind: 'article',
		title: 'Spec',
		url: 'https://example.com/spec'
	});
	await run('resource.add', {
		intent: i.id,
		kind: 'intent',
		title: 'Related',
		target_id: other.id
	});
	expect((await run('intent.get', { intent: i.id })).resources).toHaveLength(3);
});

test('a PR verdict lands in the trace naming its commit, without a resource row', async () => {
	const before = await count();
	const intent = await run('intent.create', { title: 'Judged' });
	await run('intent.update', { intent: intent.id, pr_number: 5050 });
	const g = await run('gate.define', {
		title: 'Holds',
		runner: 'test',
		spec: { path: 'gates/holds.test.ts' },
		rule: '== 1',
		strength: 'tested',
		source: { base64: Buffer.from('// holds').toString('base64') }
	});
	await run('gate.activate', { id: g.id, def_hash: g.def_hash });
	const sha = 'c'.repeat(40);
	await ci(
		'gate.report',
		{ gate_id: g.id, def_hash: g.def_hash, value: 1 },
		{ sha, ref: 'refs/pull/5050/merge', pr: 5050, event: 'pull_request', runId: 'r1' }
	);
	const measured = (await run('intent.get', { intent: intent.id })).trace.find(
		(t: { kind: string }) => t.kind === 'measured'
	);
	expect(measured.resources).toEqual([]);
	expect(`${measured.description} ${measured.summary}`).toContain(sha);
	expect(await count()).toBe(before);
	// Old commit rows are still found by kind.
	expect(await run('resource.library', { kind: 'commit' })).toEqual([]);
});

test('the maia mod records a PR on the intent, not as a resource', () => {
	const src = readFileSync(new URL('../mods/maia/hooks/register.tsx', import.meta.url), 'utf8');
	expect(src).toMatch(/op: 'intent\.update', input: \{ intent: held\.intent, pr_number/);
	expect(src).not.toMatch(/kind: 'pr'/);
});
