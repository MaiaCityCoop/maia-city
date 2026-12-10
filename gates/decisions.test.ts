// G (I-56) People are asked on the board, not in a chat. decision.list names what waits for a
// person: intents that asked a question (I-49). v2 (I-73): no gate waits for a person any more; a
// gate change travels with its intent's PR. The board shows the questions and opens the intent.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { User } from '../api/identity';
import { b64, gateDef } from '../test/helpers/fixtures';
import { useLocal } from '../test/helpers/local';

const agent: User = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
const person: User = { ...agent, agent: false };
const traveler: User = {
	id: 'u-t',
	name: 'Tom',
	role: 'traveler',
	liveRole: 'traveler',
	agent: false
};
const { run } = useLocal('gate-decisions', { as: agent });

test('a new test for a gate waits for nobody', async () => {
	const i = await run('intent.create', { title: 'Changes a gate' }, agent);
	await run(
		'gate.define',
		gateDef('gates/decided.test.ts', {
			intent: i.id,
			title: 'Decided gate',
			source: { base64: b64('decisions v1') }
		}),
		agent
	);
	const d = await run('decision.list', {}, agent);
	expect(Object.keys(d)).toEqual(['intents']);
});

test('intents that asked a person are listed until decided', async () => {
	const i = await run('intent.create', { title: 'Asks a person' }, agent);
	await run('intent.ask', { intent: i.id, question: 'Delete the old rows?' }, agent);
	let d = await run('decision.list', {}, agent);
	expect(d.intents.find((x: { id: string }) => x.id === i.id)?.question).toBe(
		'Delete the old rows?'
	);
	await run('intent.decide', { intent: i.id, decision: 'Yes' }, person);
	d = await run('decision.list', {}, agent);
	expect(d.intents.find((x: { id: string }) => x.id === i.id)).toBeUndefined();
});

test('admins only', async () => {
	await expect(run('decision.list', {}, traveler)).rejects.toThrow('forbidden');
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
