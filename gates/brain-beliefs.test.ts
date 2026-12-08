// G (I-97) Beliefs move only by an explicit verdict, and the brain keeps the agents' own words.
// hold forms a belief at 0.4 or raises one by 0.05 (never past 0.99); retire sets it to 0 and
// deletes nothing; decline and not_now change nothing; free words never move a belief. Handoffs
// keep their exact prose, one active per project and session, at most 8 per project. Journal
// entries and notes are verbatim. Spec brain-engine.md sections 7.6, 7.7, 9 and 15.
import { expect, test } from 'bun:test';
import type { Belief } from '../api/brain/types';
import { bob, useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('beliefs');
const belief = async (id: string): Promise<Belief> =>
	(await sql('SELECT * FROM brain_belief WHERE id = $1', [id]))[0];

test('hold forms a belief and raises it, never past 0.99, with a revision each time', async () => {
	const b = await run('brain.believe', { content: 'Small steps ship', verdict: 'hold' });
	expect(Number((await belief(b.belief)).confidence)).toBe(0.4);
	await run('brain.believe', { belief: b.belief, verdict: 'hold', reason: 'it held again' }, bob);
	const raised = await belief(b.belief);
	expect(Number(raised.confidence)).toBeCloseTo(0.45, 6);
	expect(raised.revisions.length).toBe(1);
	expect(raised.revisions[0]).toMatchObject({ from: 0.4, reason: 'it held again', agent: 'Codex' });
	await sql('UPDATE brain_belief SET confidence = 0.97 WHERE id = $1', [b.belief]);
	await run('brain.believe', { belief: b.belief, verdict: 'hold' });
	await run('brain.believe', { belief: b.belief, verdict: 'hold' });
	expect(Number((await belief(b.belief)).confidence)).toBe(0.99);
	// The words are the agent's, never rewritten.
	expect((await belief(b.belief)).content).toBe('Small steps ship');
});

test('decline, not_now and a missing or unknown verdict change nothing', async () => {
	const b = await run('brain.believe', { content: 'Tests first', verdict: 'hold' });
	const before = JSON.stringify(await belief(b.belief));
	await run('brain.believe', { belief: b.belief, verdict: 'decline' });
	await run('brain.believe', { belief: b.belief, verdict: 'not_now' });
	await expect(
		run('brain.believe', { belief: b.belief, reason: 'yes, I fully agree, raise it' })
	).rejects.toThrow();
	await expect(run('brain.believe', { belief: b.belief, verdict: 'yes' })).rejects.toThrow();
	expect(JSON.stringify(await belief(b.belief))).toBe(before);
	// A verdict on new words other than hold forms nothing.
	const n = await sql('SELECT count(*)::int AS n FROM brain_belief');
	await run('brain.believe', { content: 'Never mind', verdict: 'decline' });
	expect((await sql('SELECT count(*)::int AS n FROM brain_belief'))[0].n).toBe(n[0].n);
});

test('retire sets a belief to 0 and deletes nothing', async () => {
	const b = await run('brain.believe', { content: 'Big bangs work', verdict: 'hold' });
	await run('brain.believe', { belief: b.belief, verdict: 'retire', reason: 'they did not' });
	const r = await belief(b.belief);
	expect(Number(r.confidence)).toBe(0);
	expect(r.status).toBe('retired');
	expect(r.content).toBe('Big bangs work');
	await expect(run('brain.believe', { belief: b.belief, verdict: 'hold' })).rejects.toThrow(
		'retired'
	);
});

test('handoffs keep exact prose, one active per project and session, at most 8 per project', async () => {
	const prose = '  Left off at the glaze test.\n\nNext: fire tile 3 at cone 6.  ';
	await run('brain.handoff', { project: 'kiln', text: 'draft' });
	const h = await run('brain.handoff', { project: 'kiln', text: prose });
	const active = await sql(
		`SELECT id, text FROM brain_handoff WHERE project = 'kiln' AND status = 'active'`
	);
	expect(active).toEqual([{ id: h.handoff, text: prose }]);
	// Another session in the same project does not overwrite it.
	await run('brain.handoff', { project: 'kiln', text: 'Bob was here' }, bob);
	expect(
		(
			await sql(
				`SELECT count(*)::int AS n FROM brain_handoff WHERE project = 'kiln' AND status = 'active'`
			)
		)[0].n
	).toBe(2);
	for (let i = 0; i < 9; i++)
		await run('brain.handoff', { project: 'many', text: `h${i}`, session: `s${i}` });
	const many = await sql(
		`SELECT text FROM brain_handoff WHERE project = 'many' AND status = 'active' ORDER BY seq`
	);
	expect(many.length).toBe(8);
	expect(many[0].text).toBe('h1');
	const retired = await sql(
		`SELECT status FROM brain_handoff WHERE project = 'many' AND text = 'h0'`
	);
	expect(retired[0].status).toBe('retired');
});

test('journal entries and notes are verbatim and record who wrote them', async () => {
	const text = 'Quiet day.  The kiln ticked as it cooled.\n';
	const j = await run('brain.journal', { text, mood: 'calm' });
	const [jr] = await sql('SELECT text, mood, agent, person FROM brain_journal WHERE id = $1', [
		j.journal
	]);
	expect(jr).toEqual({ text, mood: 'calm', agent: 'Claude Code', person: 'Ada' });
	const n = await run('brain.mail', { kind: 'worried', text: 'The shelf is cracked.' }, bob);
	const [nr] = await sql('SELECT kind, text, agent, author FROM brain_mail WHERE id = $1', [
		n.mail
	]);
	expect(nr).toEqual({
		kind: 'worried',
		text: 'The shelf is cracked.',
		agent: 'Codex',
		author: 'agent'
	});
	await expect(run('brain.mail', { kind: 'shout', text: 'x' })).rejects.toThrow();
});
