// G (I-280) A local session's claim stays alive and hears the board without the maia mod. Until
// now only the mod kept a local session's lease (intent.heartbeat every 4 minutes) and handed it
// the board's messages (intent.inbox after every tool call, I-26); a session without the mod lost
// its claim after 10 quiet minutes and never heard an intent.message. Now live does both itself,
// in the one place every agent's call passes: each execute of the session holding a claim renews
// the lease, and the answer carries that intent's unread messages under board, each once. The mod
// adds nothing a session needs, so I-282 can delete it.
import { expect, test } from 'bun:test';
import { ada, bob, useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('claim-kept-by-calls');

async function execute(calls: Record<string, unknown>[], user: object = ada) {
	const { executeOps } = await import('../api/agent-tools');
	return (await executeOps(user as never, calls as never)) as {
		results: { ok: boolean }[];
		board?: { intent: string; messages: { body: string; sender: string }[] }[];
	};
}

const lease = async (id: string) =>
	(
		await sql(
			`SELECT extract(epoch FROM expires_at - now())::int AS left, holder FROM claim WHERE intent_id = $1`,
			[id]
		)
	)[0] as { left: number; holder: string | null };

const READ = (id: string) => [{ op: 'intent.get', input: { intent: id }, fields: ['id'] }];

test('any execute of the holding session renews its lease, a query too', async () => {
	const i = await run('intent.create', { title: 'Kept by its calls' });
	await run('intent.claim', { intent: i.id });
	await sql(`UPDATE claim SET expires_at = now() + interval '30 seconds' WHERE intent_id = $1`, [
		i.id
	]);
	expect((await lease(i.id)).left).toBeLessThan(60);
	await execute(READ(i.id));
	expect((await lease(i.id)).left).toBeGreaterThan(500);
});

test('a lapsed lease nobody took is renewed by the next call; one taken over is not', async () => {
	const i = await run('intent.create', { title: 'Lapsed while the person thought' });
	await run('intent.claim', { intent: i.id });
	await sql(`UPDATE claim SET expires_at = now() - interval '1 minute' WHERE intent_id = $1`, [
		i.id
	]);
	await execute(READ(i.id));
	expect(await lease(i.id)).toMatchObject({ holder: ada.session });
	expect((await lease(i.id)).left).toBeGreaterThan(500);

	await sql(`UPDATE claim SET expires_at = now() - interval '1 minute' WHERE intent_id = $1`, [
		i.id
	]);
	await run('intent.claim', { intent: i.id }, bob);
	await execute(READ(i.id));
	expect(await lease(i.id)).toMatchObject({ holder: bob.session });
});

test("the board's messages ride on the holder's next answer, each once, and on nobody else's", async () => {
	const i = await run('intent.create', { title: 'Hears the board' });
	await run('intent.claim', { intent: i.id });
	const name = `I-${(await sql('SELECT seq FROM intent WHERE id = $1', [i.id]))[0].seq}`;
	await execute(
		[{ op: 'intent.message', input: { intent: i.id, body: 'Use the retry helper' } }],
		bob
	);

	// Another session's answer carries nothing and renews nothing of ada's.
	const other = await execute(READ(i.id), bob);
	expect(other.board).toBeUndefined();

	const first = await execute(READ(i.id));
	expect(first.results[0].ok).toBe(true);
	expect(first.board).toEqual([
		{
			intent: name,
			messages: [expect.objectContaining({ body: 'Use the retry helper', sender: 'Codex' })]
		}
	]);
	expect((await execute(READ(i.id))).board).toBeUndefined();
});

test('a failed call still carries the board; an own intent.inbox read is not repeated', async () => {
	const i = await run('intent.create', { title: 'Hears it on a refusal too' });
	const { claim } = await run('intent.claim', { intent: i.id });
	await run('intent.message', { intent: i.id, body: 'First' }, bob);
	const failed = await execute([{ op: 'no.such_op' }]);
	expect(failed.board?.[0].messages.map((m) => m.body)).toEqual(['First']);

	await run('intent.message', { intent: i.id, body: 'Second' }, bob);
	const own = await execute([{ op: 'intent.inbox', input: { intent: i.id, token: claim.token } }]);
	expect(JSON.stringify(own.results)).toContain('Second');
	expect(own.board).toBeUndefined();
});

test('a person in the app holds nothing through it: only an MCP session is a holder here', async () => {
	const person = { ...ada, agent: false, session: null };
	const r = await execute([{ op: 'intent.list', input: {}, fields: ['id'] }], person);
	expect(r.board).toBeUndefined();
});

test('every session is told: its calls keep the claim and bring the board', async () => {
	const { buildInstructions } = await import('../api/instructions');
	const { getAdapters } = await import('../api/adapters');
	const text = await buildInstructions(getAdapters(), ada as never);
	expect(text).toMatch(/execute[^\n]*renews[^\n]*board/);
});
