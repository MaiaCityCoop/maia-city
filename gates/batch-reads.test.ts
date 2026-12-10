// G (I-171) Batch reads: one execute call reads many records, and only the fields asked for.
// Seen 2026-12-09: reading the research and trace of 170 intents took 170 intent.get calls, 20 per
// execute, and each batch of 20 answered 1.5 to 4.1 MB: every intent.get repeats the 67 global
// gates (about 37 KB each time), and a busy intent carries hundreds of trace records. Now every
// call to execute takes two standard options, for every query op, in one place (api/agent-tools):
//   - each: run the same query once per input (merged over input), at most EACH_MAX, in order;
//     a failed item answers { error } in its slot and the rest still run. Mutations refuse it.
//   - fields: keep only the named paths ("trace.title"), walking through arrays.
// avenMAIA is no exception: her execute is everyone's, each and fields included, and what she may
// run is decided by the same authorize, from her group, never more than her person's.
// Deny by default (I-173) holds for a batch: the op is authorized once before any item runs, and
// runOp authorizes every item again.
import { expect, test } from 'bun:test';
import { useBrain } from '../test/helpers/brain';

const { run } = useBrain('batch-reads');

const traveler = { id: 'u-tess', name: 'Tess', role: 'traveler', liveRole: 'traveler' };

async function execute(calls: Record<string, unknown>[], user?: object) {
	const { executeOps } = await import('../api/agent-tools');
	const { ada } = await import('../test/helpers/brain');
	return executeOps((user ?? ada) as never, calls as never);
}

async function seed(n: number) {
	const names: string[] = [];
	for (let i = 0; i < n; i++) {
		const { id } = await run('intent.create', {
			title: `Batch ${i}`,
			research: `Research ${i}. ${'What we read and measured. '.repeat(20)}`,
			goal: `Goal ${i}`
		});
		for (let k = 0; k < 3; k++)
			await run('trace.append', {
				intent: id,
				kind: k ? 'tested' : 'decided',
				title: `Record ${k} of ${i}`,
				summary: 'A long summary. '.repeat(30)
			});
		names.push(`I-${(await run('intent.get', { intent: id })).seq}`);
	}
	return names;
}

test('fields keeps only the named paths, through arrays', async () => {
	const [name] = await seed(1);
	const whole = await execute([{ op: 'intent.get', input: { intent: name } }]);
	const picked = await execute([
		{ op: 'intent.get', input: { intent: name }, fields: ['name', 'research', 'trace.kind'] }
	]);
	const r = (picked.results[0] as { result: Record<string, unknown> }).result;
	expect(Object.keys(r).sort()).toEqual(['name', 'research', 'trace']);
	expect(r.name).toBe(name);
	expect(r.trace).toHaveLength(3);
	for (const t of r.trace as Record<string, unknown>[]) expect(Object.keys(t)).toEqual(['kind']);
	// The global gates (repeated in every intent.get) and the summaries are gone, so it is smaller.
	const text = JSON.stringify(picked);
	expect(text).not.toContain('"gates"');
	expect(text).not.toContain('A long summary.');
	expect(text.length).toBeLessThan(JSON.stringify(whole).length);
	// On a list, fields applies to each row.
	const list = await execute([{ op: 'intent.list', fields: ['name', 'state'] }]);
	for (const row of (list.results[0] as { result: Record<string, unknown>[] }).result)
		expect(Object.keys(row).sort()).toEqual(['name', 'state']);
});

test('each reads many in one call, in order; a missing one answers its error in its slot', async () => {
	const names = await seed(25);
	const each = [...names.map((intent) => ({ intent })), { intent: 'I-999999' }];
	const r = await execute([{ op: 'intent.get', each, fields: ['name', 'trace.title'] }]);
	expect('stoppedAt' in r).toBe(false);
	const rows = (r.results[0] as { ok: boolean; result: Record<string, unknown>[] }).result;
	expect(rows).toHaveLength(26);
	expect(rows.slice(0, 25).map((x) => x.name)).toEqual(names);
	expect((rows[0].trace as unknown[]).length).toBe(3);
	expect(rows[25]).toEqual({ error: 'not_found' });
});

test('each merges every item over input', async () => {
	const names = await seed(2);
	const r = await execute([
		{
			op: 'intent.get',
			input: { intent: names[0] },
			each: [{}, { intent: names[1] }],
			fields: ['name']
		}
	]);
	expect((r.results[0] as { result: unknown }).result).toEqual([
		{ name: names[0] },
		{ name: names[1] }
	]);
});

test('each is for queries: a mutation with each is refused and writes nothing', async () => {
	const r = await execute([{ op: 'intent.create', each: [{ title: 'A' }, { title: 'B' }] }]);
	expect(r).toMatchObject({ stoppedAt: 0, results: [{ ok: false, error: 'each_is_for_queries' }] });
	const titles = (
		(await execute([{ op: 'intent.list', fields: ['title'] }])).results[0] as {
			result: { title: string }[];
		}
	).result.map((i) => i.title);
	expect(titles).not.toContain('A');
	expect(titles).not.toContain('B');
});

test('each is bounded and needs a known op', async () => {
	const { EACH_MAX } = await import('../api/agent-tools');
	const long = Array.from({ length: EACH_MAX + 1 }, () => ({ intent: 'I-1' }));
	expect((await execute([{ op: 'intent.get', each: long }])).results[0]).toMatchObject({
		ok: false,
		error: 'each_too_long'
	});
	expect((await execute([{ op: 'nope.get', each: [{}] }])).results[0]).toMatchObject({
		ok: false,
		error: 'unknown_op'
	});
});

test('a batch is refused whole for an op the principal may not run, and says nothing of its kind', async () => {
	const [name] = await seed(1);
	for (const op of ['intent.get', 'intent.create'])
		expect(
			(await execute([{ op, each: [{ intent: name }, { title: 'X' }] }], traveler)).results[0]
		).toMatchObject({ ok: false, error: 'forbidden' });
});

test('avenMAIA has the same execute, decided by the same authorize', async () => {
	const { maiaToolsFor } = await import('../api/ops/maia');
	const tool = maiaToolsFor({ name: 'Ada', role: 'admin' } as never).find(
		(t) => t.function.name === 'execute'
	);
	const item = (tool!.function.parameters as { properties: { calls: { items: unknown } } })
		.properties.calls.items as { properties: Record<string, unknown> };
	expect(Object.keys(item.properties).sort()).toEqual(['each', 'fields', 'input', 'op']);
	const her = { ...traveler, id: 'u-maia', name: 'avenMAIA', role: 'admin', liveRole: 'admin' };
	const maia = { ...her, agent: true, client: 'avenMAIA' };
	const names = await seed(2);
	const read = await execute(
		[{ op: 'intent.get', each: names.map((intent) => ({ intent })), fields: ['name'] }],
		maia
	);
	expect((read.results[0] as { result: unknown }).result).toEqual(names.map((name) => ({ name })));
	// Her person may list members; her group may not, so neither may her batch.
	expect((await execute([{ op: 'members.list', each: [{}] }], maia)).results[0]).toMatchObject({
		ok: false,
		error: 'forbidden'
	});
	// Junk from a model is refused in the one shared place, not by a filter of hers.
	expect((await execute([{ op: 'intent.get', each: 'all' }], maia)).results[0]).toMatchObject({
		ok: false,
		error: 'bad_input: each is a list of inputs'
	});
});
