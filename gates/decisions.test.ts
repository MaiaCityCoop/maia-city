// G (I-56) People are asked on the board, not in a chat. decision.list names what waits for a
// person: intents that asked a question (I-49). v2 (I-73): no gate waits for a person any more; a
// gate change travels with its intent's PR. The board shows the questions and opens the intent.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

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

test('a new test for a gate waits for nobody', async () => {
	const i = await runOp('intent.create', { title: 'Changes a gate' }, agent);
	await runOp(
		'gate.define',
		{
			intent: i.id,
			title: 'Decided gate',
			runner: 'test',
			spec: { path: 'gates/decided.test.ts' },
			rule: '== 1',
			strength: 'tested',
			source: { base64: Buffer.from('decisions v1').toString('base64') }
		},
		agent
	);
	const d = await runOp('decision.list', {}, agent);
	expect(Object.keys(d)).toEqual(['intents']);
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

test('the board shows what waits for a person and opens the intent', () => {
	const board = readFileSync('src/lib/IntentBoard.svelte', 'utf8');
	expect(board).toContain("'decision.list'");
	// v2 (I-327): the list is an IntentRefs of the waiting intents, each opening its intent.
	expect(board).toMatch(/decisions\.value\?\.intents[\s\S]{0,120}title: d\.question/);
	expect(board).toMatch(/<IntentRefs refs=\{waiting\} onIntent=\{onOpen\}/);
	expect(readFileSync('src/lib/IntentRefs.svelte', 'utf8')).toMatch(
		/onclick=\{\(\) => onIntent\(r\.name\)\}/
	);
});
