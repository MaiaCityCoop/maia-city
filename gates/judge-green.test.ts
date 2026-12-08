// I-166: the 'maia judge' check reads pass on a green PR. 2026-12-08: #351, #390 and #395 merged
// with every gate green while their judge check read fail: '0 failed, 0 not reported, 1 open'. The
// judge posts the check when the PR's gate run finishes, and counts the intent's open todos
// (I-144); the worker ticked or dropped them afterwards, and nothing posted the check again. Now a
// change to the intent's todos posts it again from the PR's last finished run, so a PR whose gates
// pass and whose work is closed reads pass, and a todo added later turns it red again. Against a
// local API with a fake forge (no network).
import { afterAll, beforeAll, expect, test } from 'bun:test';

import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';

type Check = { sha: string; name: string; conclusion: string; title: string };
const checks: Check[] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input: object, user: User) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
const person: User = { id: 'u-judge', name: 'Sam', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-judge-green-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input, user) => ops.runOp(name, input, user);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
	const { setForge } = await import('../api/forge');
	setForge({
		check: async (c: Check) => void checks.push(c),
		pulls: async () => ({}),
		dispatch: async () => {}
	});
});
afterAll(() => stop());

const pr = (n: number, run: string): CiClaims => ({
	sha: `${n}`.padStart(40, 'a'),
	ref: `refs/pull/${n}/merge`,
	pr: n,
	event: 'pull_request',
	runId: run
});
const HEAD = (n: number) => `${n}`.padStart(40, 'b');
const last = (n: number) => checks.filter((c) => c.sha === HEAD(n)).at(-1);

/** An intent in working with its PR, one open todo, and its PR's gate run finished. */
async function building(n: number) {
	const i = await run('intent.create', { title: `Built in #${n}` }, person);
	const todo = await run('todo.add', { intent: i.id, title: 'Tick me' }, person);
	await run('intent.update', { intent: i.id, pr_number: n }, person);
	const claims = pr(n, `run-${n}`);
	await ci('gate.plan', {}, claims);
	// Every planned gate passes on this commit: none fails and none is missing.
	const done = await ci('gate.finish', { head_sha: HEAD(n) }, claims);
	expect(done.failing).toEqual([]);
	expect(done.missing).toEqual([]);
	return { intent: i.id as string, todo: todo.id as string };
}

test('a red check from an open todo turns green when the todo is ticked', async () => {
	const { todo } = await building(501);
	expect(last(501)?.conclusion).toBe('failure');
	expect(last(501)?.title).toContain('1 open');
	await run('todo.update', { id: todo, done: true }, person);
	expect(last(501)?.conclusion).toBe('success');
	expect(last(501)?.name).toBe('maia judge');
});

test('dropping the todo with a reason turns it green too', async () => {
	const { todo } = await building(502);
	await run('todo.update', { id: todo, drop: 'Checked after the release' }, person);
	expect(last(502)?.conclusion).toBe('success');
});

test('a todo added after the run turns the check red again', async () => {
	const { intent, todo } = await building(503);
	await run('todo.update', { id: todo, done: true }, person);
	expect(last(503)?.conclusion).toBe('success');
	await run('todo.add', { intent, title: 'One more thing' }, person);
	expect(last(503)?.conclusion).toBe('failure');
});

test('an intent without a finished PR run posts nothing', async () => {
	const before = checks.length;
	const i = await run('intent.create', { title: 'No PR yet' }, person);
	const t = await run('todo.add', { intent: i.id, title: 'Plan it' }, person);
	await run('todo.update', { id: t.id, done: true }, person);
	expect(checks.length).toBe(before);
});
