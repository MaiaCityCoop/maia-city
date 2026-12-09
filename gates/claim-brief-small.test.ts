// G (I-216) A claim made through the connector answers small enough to be kept. Seen 2026-12-09:
// intent.claim on I-214 answered 71,213 characters, because its brief was the whole intent.get:
// every global gate in full and up to 500 trace records. Claude Code replaced the answer with a
// "saved to a file" note, so the mod's noteClaims found no claim: no status line, no heartbeat.
// The claim now answers a brief: what to build (goal, research, todos, its own gates) and the
// newest trace titles. The rules arrive as the MCP instructions; intent.get still has everything.
import { expect, test } from 'bun:test';
import { useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('claim-brief-small');

/** Claude Code keeps an MCP answer up to 25,000 tokens; a brief stays far below that. */
const LIMIT = 20_000;

test('a claim answers a brief that stays small however many gates and trace records there are', async () => {
	const i = await run('intent.create', {
		title: 'Busy intent',
		goal: 'Build the thing.\n\n## First principles\n\nCut the copy.'
	});
	await run('todo.add', { intent: i.id, title: 'Write the test' });
	// A board with many global gates, each with a long description.
	for (let n = 0; n < 150; n++)
		await sql(
			`INSERT INTO gate (id, title, description, runner, spec, rule, strength, scope, owner, state)
			 VALUES ($1, $2, $3, 'test', $4, '== 1', 'tested', 'global', 'Ada', 'active')`,
			[
				crypto.randomUUID(),
				`Global rule ${n}`,
				'A long description of a global rule. '.repeat(20),
				JSON.stringify({ path: `gates/rule-${n}.test.ts` })
			]
		);
	// A long history.
	for (let n = 0; n < 60; n++)
		await run('trace.append', {
			intent: i.id,
			kind: 'note',
			title: `Checkpoint ${n}`,
			summary: 'Measured and decided. '.repeat(300)
		});

	const full = await run('intent.get', { intent: i.id });
	expect(JSON.stringify(full).length).toBeGreaterThan(LIMIT);

	const got = await run('intent.claim', { intent: i.id });
	expect(JSON.stringify(got).length).toBeLessThan(LIMIT);
	// The mod keeps the claim from these.
	expect(got.claim.token).toBeGreaterThan(0);
	expect(got.brief).toMatchObject({ id: i.id, name: full.name, title: 'Busy intent' });
	expect(got.brief.state).toBe('idea');
	// What to build is there.
	expect(got.brief.goal).toContain('Build the thing.');
	expect(got.brief.todos.map((t: { title: string }) => t.title)).toEqual(['Write the test']);
	// The newest trace titles, and how many there are in all.
	expect(got.brief.trace[0].title).toMatch(/Claimed by/);
	expect(got.brief.trace_count).toBeGreaterThan(60);
	// No global gate is repeated: the rules come with the MCP instructions.
	expect(got.brief.gates.every((g: { required: boolean }) => g.required)).toBe(true);
});

test("the brief carries the intent's own gates for the mod's first prompt", async () => {
	const i = await run('intent.create', { title: 'With a gate' });
	const g = await run('gate.define', {
		intent: i.id,
		title: 'Its own gate',
		runner: 'test',
		spec: { path: 'gates/own.test.ts' },
		rule: '== 1',
		strength: 'tested',
		source: { base64: btoa('test') }
	});
	const { brief } = await run('intent.claim', { intent: i.id });
	expect(brief.gates).toEqual([
		expect.objectContaining({ id: g.id, title: 'Its own gate', required: true })
	]);
});

test('agents are told the claim answers a brief and where the rest is', async () => {
	const { claimOps } = await import('../api/ops/claims');
	const claim = claimOps.find((o) => o.name === 'intent.claim')!;
	expect(claim.description).toMatch(/not the global ones/);
	expect(claim.description).toMatch(/Read the rest with intent\.get/);
});
