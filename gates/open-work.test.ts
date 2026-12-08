// G (I-144) An intent cannot merge while a todo is open or one of its gates is red. One check,
// open work, names the todos neither done nor dropped and the required gates without a passing
// verdict: the judge's check on the intent's PR fails while it is not empty, and intent.move to
// merged, proposal, shipping or live refuses (open_work) the same list; a move back is free. A
// todo no longer needed is dropped with a reason, which closes it; it is never removed once the
// intent is being built.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';

/* eslint-disable @typescript-eslint/no-explicit-any */
let run: (name: string, input?: object) => Promise<any>;
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
type Check = { sha: string; name: string; conclusion: string; summary: string };
const posted: Check[] = [];
const person = { id: 'u-ow', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true } as const;

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	stop = (
		await startLocal({
			dataDir: 'memory://',
			apiUrl: 'http://localhost:0',
			filesDir: `/tmp/maia-gate-openwork-${process.pid}`
		})
	).stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, person as never);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
	const { setForge } = await import('../api/forge');
	setForge({ check: async (c: Check) => void posted.push(c) } as never);
});
afterAll(() => stop());

const pr = (n: number, sha: string): CiClaims => ({
	sha,
	ref: `refs/pull/${n}/merge`,
	pr: n,
	event: 'pull_request',
	runId: `r${n}-${sha.slice(0, 4)}`
});

/** A defined intent in working with one todo and one gate of its own, on PR n. */
async function building(n: number, todo = 'Write it') {
	const { id } = await run('intent.create', {
		title: `Work ${n}`,
		research: 'Read.',
		goal: '## First principles\nOne check.'
	});
	const t = await run('todo.add', { intent: id, title: todo });
	const g = await run('gate.define', {
		intent: id,
		title: `works ${n}`,
		runner: 'test',
		strength: 'tested',
		spec: { path: `gates/works-${n}.test.ts` },
		rule: '== 1',
		source: { base64: Buffer.from(`// works ${n}`).toString('base64') }
	});
	await run('intent.move', { intent: id, state: 'defined' });
	await run('intent.move', { intent: id, state: 'working' });
	await run('intent.update', { intent: id, pr_number: n });
	const name = (await run('intent.get', { intent: id })).gates.find((x: any) => x.id === g.id).name;
	return { id: id as string, todo: t.id as string, gate: name as string };
}

/** Reports every planned gate of the run as given (default: passing) and finishes it. */
async function judge(claims: CiClaims, value = 1) {
	const plan = (await ci('gate.plan', {}, claims)).gates as { gate_id: string; def_hash: string }[];
	for (const g of plan)
		await ci('gate.report', { gate_id: g.gate_id, def_hash: g.def_hash, value }, claims);
	return ci('gate.finish', { head_sha: 'b'.repeat(40) }, claims);
}

test('an open todo fails the judge on the intent PR, naming it, though every gate passed', async () => {
	const w = await building(501, 'Write the parser');
	const r = await judge(pr(501, '5'.repeat(40)));
	expect(r.conclusion).toBe('failure');
	expect(r.open).toEqual(['todo: Write the parser']);
	expect(posted.at(-1)!.conclusion).toBe('failure');
	expect(posted.at(-1)!.summary).toContain('Write the parser');
	await run('todo.update', { id: w.todo, done: true });
	const again = await judge(pr(501, '6'.repeat(40)));
	expect([again.conclusion, again.open]).toEqual(['success', []]);
});

test('a required gate red on the PR fails the judge and is named as open', async () => {
	const w = await building(502);
	await run('todo.update', { id: w.todo, done: true });
	const r = await judge(pr(502, '7'.repeat(40)), 0);
	expect(r.conclusion).toBe('failure');
	expect(r.open).toContain(`gate: ${w.gate}`);
});

test('intent.move past working refuses open work with the same list; a move back is free', async () => {
	const w = await building(503, 'Ship the thing');
	const past = (state: string) => run('intent.move', { intent: w.id, state });
	for (const state of ['merged', 'proposal', 'shipping', 'live'])
		await expect(past(state)).rejects.toThrow(`open_work: todo: Ship the thing; gate: ${w.gate}`);
	await run('todo.update', { id: w.todo, done: true });
	await expect(past('merged')).rejects.toThrow(`open_work: gate: ${w.gate}`);
	// Green on its PR: nothing is open, the move goes through.
	expect((await judge(pr(503, '8'.repeat(40)))).conclusion).toBe('success');
	await past('merged');
	expect((await run('intent.get', { intent: w.id })).state).toBe('merged');
	// A revert: back to working with new open work is allowed, and forward is refused again.
	const late = await run('todo.add', { intent: w.id, title: 'Fix the revert' });
	await past('working');
	expect((await run('intent.get', { intent: w.id })).state).toBe('working');
	await expect(past('merged')).rejects.toThrow('open_work: todo: Fix the revert');
	await run('todo.update', { id: late.id, drop: 'Not needed after all' });
	await past('merged');
});

test('a todo is dropped with a reason, never removed once the intent is built', async () => {
	const w = await building(504, 'Maybe later');
	await expect(run('todo.update', { id: w.todo, drop: '' })).rejects.toThrow();
	await expect(run('todo.remove', { id: w.todo })).rejects.toThrow('open_work');
	await run('todo.update', { id: w.todo, drop: 'Covered by I-1' });
	const t = (await run('intent.get', { intent: w.id })).todos[0];
	expect(t).toMatchObject({ done: true, dropped: 'Covered by I-1' });
	// Ticking it again as done clears the reason: done and dropped are never both said.
	await run('todo.update', { id: w.todo, done: true });
	expect((await run('intent.get', { intent: w.id })).todos[0].dropped).toBeNull();
	// An idea's todos may still be removed: nothing is being built yet.
	const { id } = await run('intent.create', { title: 'Idea' });
	const t2 = await run('todo.add', { intent: id, title: 'Draft' });
	await run('todo.remove', { id: t2.id });
});
