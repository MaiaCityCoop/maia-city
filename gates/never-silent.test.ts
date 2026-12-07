// G (I-49) A reverted or blocked intent never sits silently. Seen on I-28: revert #138 moved it
// back to working but kept PR #135, so no worker was offered it, and the decision it waited for
// lived only in a trace record. A red main or next now clears the old PR and hands the intent
// back to a worker; an intent that needs a person's decision carries the question on its card
// (intent.ask), workers leave it alone, and intent.decide answers it.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { CiClaims } from '../api/ci';
import { boardOf } from '../mods/maia/hooks/board';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input?: object) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
const admin = { id: 'u-admin', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-silent-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, admin);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
});
afterAll(() => stop());

const push = (branch: string): CiClaims => ({
	sha: 'c'.repeat(40),
	ref: `refs/heads/${branch}`,
	pr: null,
	event: 'push',
	runId: 'r1'
});
const row = async (id: string) =>
	(await run('intent.list')).find((x: { id: string }) => x.id === id);
const trace = async (id: string) =>
	(await run('intent.get', { intent: id })).trace as { kind: string; title: string }[];

test('a red main clears the old PR and hands the intent back to a worker', async () => {
	const i = await run('intent.create', { title: 'Turns main red', state: 'merged' });
	await run('intent.update', { intent: i.id, pr_number: 501 });
	const r = await ci('state.red', { pr: 501, sha: 'd'.repeat(40), gates: ['G-12'] }, push('main'));
	expect(r.moved.length).toBe(1);
	const after = await row(i.id);
	expect([after.state, after.pr_number, after.delegate_to]).toEqual(['working', null, 'claude']);
	expect(boardOf([{ ...after, claim_agent: null }]).delegated.map((x) => x.id)).toEqual([i.id]);
	expect((await trace(i.id)).some((t) => /PR #501/.test(t.title) && /clear/i.test(t.title))).toBe(
		true
	);
});

test('a red train on next does the same', async () => {
	// I-78: an intent on next is merged (being checked) or, once green, in proposal.
	const i = await run('intent.create', { title: 'Breaks next', state: 'proposal' });
	await run('intent.update', { intent: i.id, pr_number: 502 });
	await ci('state.red_train', { pr: 502, sha: 'e'.repeat(40), checks: ['smoke'] }, push('next'));
	const after = await row(i.id);
	expect([after.state, after.pr_number, after.delegate_to]).toEqual(['working', null, 'claude']);
});

test('an intent that needs a decision says so, and workers leave it alone', async () => {
	const i = await run('intent.create', { title: 'Needs a looser gate' });
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	await run('intent.ask', { intent: i.id, question: 'May G-12 accept guideline-only text?' });
	const asked = await row(i.id);
	expect(asked.needs_decision).toBe('May G-12 accept guideline-only text?');
	expect(boardOf([{ ...asked, claim_agent: null }]).delegated).toEqual([]);
	const t = await trace(i.id);
	expect(t[0].kind).toBe('blocked');
	expect(t[0].title).toMatch(/G-12/);

	await run('intent.decide', { intent: i.id, decision: 'Yes, define a new G-12 version.' });
	const decided = await row(i.id);
	expect(decided.needs_decision).toBeNull();
	expect(boardOf([{ ...decided, claim_agent: null }]).delegated.map((x) => x.id)).toEqual([i.id]);
	expect((await trace(i.id))[0].kind).toBe('decided');
});

test('the card shows the question, live', () => {
	const ops = readFileSync('api/ops/intents.ts', 'utf8');
	expect(/BOARD_SQL = `[^`]*needs_decision/.test(ops)).toBe(true);
	const card = readFileSync('src/lib/IntentBoard.svelte', 'utf8');
	expect(card).toContain('needs_decision');
});
