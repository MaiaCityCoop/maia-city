// G (I-253) A worker waits on live, not on GitHub.
// 2026-12-10: every cloud worker polled GitHub's check-runs once a minute for up to 30 minutes
// after each push, spending GitHub's quota on facts live already holds: GitHub's webhook writes each
// PR's checks, conflict and review into pr_facts (I-220). Now a worker asks live:
//   - intent.changes answers the intent's state, its PR's head and facts and its unread messages;
//   - changed is true on the first ask and whenever the facts, the state or the inbox moved since
//     the at it last answered, and false otherwise;
//   - the worker's instructions watch with intent.changes, and read GitHub only to learn why a check
//     failed.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { User } from '../api/identity';

const admin: User = {
	id: 'u-changes',
	name: 'Ada',
	role: 'admin',
	liveRole: 'admin',
	agent: false
};
let run: (name: string, input: object) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let stop = async () => {};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-changes-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	const ctx = ops.contextFor(admin);
	run = (name, input) => ops.runOp(name, input, admin);
	// One database for the whole file, even if another file's local live replaces the global one.
	sql = (q, p = []) => ctx.db.query(q, p);
});
afterAll(() => stop());

const facts = (judge: string) => ({
	conflict: false,
	review: false,
	queued: false,
	checks: [
		{ name: 'ci', state: 'passed' },
		{ name: 'maia judge', state: judge }
	]
});

test('a worker learns what changed for its intent from live, and only when something did', async () => {
	const { id } = await run('intent.create', { title: 'Waits on live' });
	await sql('UPDATE intent SET pr_number = 901 WHERE id = $1', [id]);
	await sql(
		`INSERT INTO pr_facts (pr_number, head_sha, facts, updated_at) VALUES (901, 'h1', $1::jsonb, now())`,
		[JSON.stringify(facts('running'))]
	);
	const first = await run('intent.changes', { intent: id });
	expect(first.changed).toBe(true);
	expect(first.head_sha).toBe('h1');
	expect(first.facts.checks.find((c: { name: string }) => c.name === 'maia judge').state).toBe(
		'running'
	);
	expect(first.unread).toBe(0);

	const quiet = await run('intent.changes', {
		intent: id,
		since: new Date(first.at).toISOString()
	});
	expect(quiet.changed).toBe(false);

	// GitHub's webhook reports the judge.
	await sql(
		`UPDATE pr_facts SET facts = $1::jsonb, updated_at = now() + interval '1 second' WHERE pr_number = 901`,
		[JSON.stringify(facts('passed'))]
	);
	const judged = await run('intent.changes', {
		intent: id,
		since: new Date(quiet.at).toISOString()
	});
	expect(judged.changed).toBe(true);
	expect(judged.facts.checks.find((c: { name: string }) => c.name === 'maia judge').state).toBe(
		'passed'
	);

	// A message for the intent is a change until it is read.
	await run('intent.message', { intent: id, body: 'Rebase on main, please.' });
	const told = await run('intent.changes', {
		intent: id,
		since: new Date(judged.at).toISOString()
	});
	expect(told.changed).toBe(true);
	expect(told.unread).toBe(1);
});

test("the worker's instructions watch with intent.changes and read GitHub only for a failure's why", () => {
	const worker = readFileSync('cloud/worker.md', 'utf8');
	const watch = worker.slice(worker.indexOf('## Ending every run'));
	expect(watch).toContain('`intent.changes`');
	expect(watch).toMatch(/Only when a check failed, read why from GitHub/);
	expect(watch).not.toMatch(/Watch the PR's checks for the pushed commit with `gh api/);
});
