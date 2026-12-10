// I-243: an intent git delivers while its gate proposals are not applied says so. Seen on I-184:
// main went red after #453, the hand-back put its five gates back to draft, and state.sync then
// carried I-184 to live from git with no word that G-232 and G-240..G-243 held nothing.
import { expect, test } from 'bun:test';
import { closeWork } from '../test/helpers/close-work';
import { b64, claims, gateDef } from '../test/helpers/fixtures';
import { actors, useLocal } from '../test/helpers/local';

const { run, ci } = useLocal('delivered-gates', { as: actors.agent });

test('a delivered intent with unapplied gates leaves a trace naming them, once', async () => {
	const make = async (title: string, propose: boolean) => {
		const { id } = await run('intent.create', {
			title,
			goal: '## First principles\nKeep.',
			research: 'Why.'
		});
		await run('todo.add', { intent: id, title: 't' });
		const g = await run(
			'gate.define',
			gateDef('gates/arch/x.ts', {
				...(propose ? { intent: id } : {}),
				title,
				runner: 'metric',
				rule: '== 0',
				source: { base64: b64(title) }
			})
		);
		await run('intent.require', { intent: id, gate: g.id });
		await closeWork(id);
		await run('intent.move', { intent: id, state: 'working' });
		const name = (await run('intent.list')).find((i: any) => i.id === id).name as string;
		return { id, name, gate: (await run('gate.get', { id: g.id })).name as string };
	};
	const handedBack = await make('Handed back, but its code stayed on main', true);
	const plain = await make('Delivered with nothing proposed', false);

	const main = claims.main('b'.repeat(40), { runId: '1' });
	const report = {
		intents: [handedBack, plain].map((i) => ({
			name: i.name,
			sha: 'a'.repeat(40),
			next: false,
			live: false
		})),
		reverted: []
	};
	await ci('state.sync', report, main);

	const titles = async (id: string) =>
		((await run('intent.get', { intent: id })).trace as { title: string }[]).map((t) => t.title);
	const flagged = (await titles(handedBack.id)).filter((t) => /not active/.test(t));
	expect(flagged).toHaveLength(1);
	expect(flagged[0]).toContain(handedBack.gate);
	expect((await run('gate.get', { id: handedBack.gate })).state).toBe('draft');
	expect((await titles(plain.id)).some((t) => /not active/.test(t))).toBe(false);

	// A second sync moves nothing and says nothing new.
	expect((await ci('state.sync', report, main)).moved).toEqual([]);
	expect((await titles(handedBack.id)).filter((t) => /not active/.test(t))).toHaveLength(1);
});
