// G (I-56) People are asked on the board, not in a chat. decision.list names what waits for a
// person: a new test or spec for a gate that was ever active (an agent cannot activate it, I-53)
// and intents that asked a question (I-49). The board shows them; a gate opens in the gate viewer.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let runOp: (name: string, input: unknown, user: any) => Promise<any>;
let stop = async () => {};
const agent = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
const person = { ...agent, agent: false };
const traveler = { id: 'u-t', name: 'Tom', role: 'traveler', liveRole: 'traveler', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-decisions-${process.pid}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
});
afterAll(() => stop());

const def = (id: string | undefined, src: string) => ({
	...(id ? { id } : {}),
	title: 'Decided gate',
	runner: 'test',
	spec: { path: 'gates/decided.test.ts' },
	rule: '== 1',
	strength: 'tested',
	source: { base64: Buffer.from(src).toString('base64') }
});

test('a new test for an active gate waits for a person until one activates it', async () => {
	const g = await runOp('gate.define', def(undefined, 'decisions v1'), agent);
	await runOp('gate.activate', { id: g.id, def_hash: g.def_hash }, agent);
	const fresh = await runOp('gate.define', def(undefined, 'never active yet'), agent);
	let d = await runOp('decision.list', {}, agent);
	expect(d.gates.map((x: { gate_id: string }) => x.gate_id)).not.toContain(g.id);
	expect(d.gates.map((x: { gate_id: string }) => x.gate_id)).not.toContain(fresh.id);

	const v2 = await runOp('gate.define', def(g.id, 'decisions v2'), agent);
	d = await runOp('decision.list', {}, agent);
	const waiting = d.gates.find((x: { gate_id: string }) => x.gate_id === g.id);
	expect(waiting.def_hash).toBe(v2.def_hash);
	expect(waiting.name).toMatch(/^G-\d+$/);

	await runOp('gate.activate', { id: g.id, def_hash: v2.def_hash }, person);
	d = await runOp('decision.list', {}, agent);
	expect(d.gates.map((x: { gate_id: string }) => x.gate_id)).not.toContain(g.id);
});

test('intents that asked a person are listed until decided', async () => {
	const i = await runOp('intent.create', { title: 'Asks a person' }, agent);
	await runOp('intent.ask', { intent: i.id, question: 'Delete the old rows?' }, agent);
	let d = await runOp('decision.list', {}, agent);
	expect(d.intents.find((x: { id: string }) => x.id === i.id)?.question).toBe(
		'Delete the old rows?'
	);
	await runOp('intent.decide', { intent: i.id, decision: 'Yes' }, person);
	d = await runOp('decision.list', {}, agent);
	expect(d.intents.find((x: { id: string }) => x.id === i.id)).toBeUndefined();
});

test('admins only', async () => {
	await expect(runOp('decision.list', {}, traveler)).rejects.toThrow('forbidden');
});

test('the board shows what waits for a person, and a gate opens in the gate viewer', () => {
	const board = readFileSync('src/lib/IntentBoard.svelte', 'utf8');
	expect(board).toContain("'decision.list'");
	expect(board).toMatch(/onGate\(/);
	const page = readFileSync('src/routes/+page.svelte', 'utf8');
	expect(page).toMatch(/<IntentBoard[\s\S]{0,200}onGate=/);
});
