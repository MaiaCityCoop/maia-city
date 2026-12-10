// G (I-268) A session sees its PR's gates before it pushes. `gate.plan` needs CI's OIDC token, so a
// red ratchet was only seen after a CI round. Now `gate.preview { intent }` answers a person with
// the plan CI would make for that intent's PR (the active global gates, the delivered intents'
// gates and the intent's own, with its proposed versions laid over the active ones), and with what
// the judge holds each one to (rule, tolerance, baseline, main's last value). `bun run
// gates:changed <preview.json>` measures those gates in the workspace and judges them as the judge
// would judge the PR (judgeChange: the looser of the baseline and main's value, never past the rule).
// I-300: the preview is one short row per gate, read here by its own columns.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('gates-changed');

const source = (s: string) => ({ base64: Buffer.from(`// ${s}`).toString('base64') });

async function defined(title: string) {
	const intent = await run('intent.create', { title });
	await sql(`UPDATE intent SET state = 'defined' WHERE id = $1`, [intent.id]);
	return intent.id as string;
}

test("gate.preview answers a person with the intent's PR plan and what each gate is held to", async () => {
	const owner = await defined('Owns the global gate');
	const def = {
		intent: owner,
		title: 'Bundle stays small',
		runner: 'metric',
		spec: { path: 'scripts/bundle-size.ts' },
		rule: '<= 10',
		strength: 'tested',
		scope: 'global'
	};
	const g = await run('gate.define', { ...def, source: source('size v1') });
	await sql(`UPDATE gate SET state = 'active', def_hash = $2, scope = 'global' WHERE id = $1`, [
		g.id,
		g.def_hash
	]);
	await sql(
		`INSERT INTO baseline (id, gate_id, value, commit_sha) VALUES (gen_random_uuid(), $1, 5, $2)`,
		[g.id, 'a'.repeat(40)]
	);
	await sql(
		`INSERT INTO verdict (id, gate_id, def_hash, commit_sha, value, pass, judge, ref)
		 VALUES (gen_random_uuid(), $1, $2, $3, 7, true, 'test', 'refs/heads/main')`,
		[g.id, g.def_hash, 'b'.repeat(40)]
	);

	const mine = await defined('Builds the preview');
	const own = await run('gate.define', {
		intent: mine,
		title: 'Preview holds',
		runner: 'test',
		spec: { path: 'gates/preview.test.ts' },
		rule: '== 1',
		strength: 'tested',
		scope: 'referenced',
		source: source('own v1')
	});
	const other = await defined('Someone else');

	// I-300: one short row per gate, in the answer's own columns.
	type Preview = { intent: string; columns: string[]; gates: unknown[][] };
	const rowsOf = (p: Preview) =>
		p.gates.map((r) => Object.fromEntries(p.columns.map((c, i) => [c, r[i]])));
	const preview = (await run('gate.preview', { intent: mine })) as Preview;
	expect(preview.intent).toMatch(/^I-\d+$/);
	const name = (seq: string) => `G-${seq}`;
	const [gSeq] = await sql('SELECT seq FROM gate WHERE id = $1', [g.id]);
	const [ownSeq] = await sql('SELECT seq FROM gate WHERE id = $1', [own.id]);
	const rows = rowsOf(preview);
	const size = rows.find((x) => x.name === name(gSeq.seq))!;
	expect(size).toMatchObject({
		rule: '<= 10',
		baseline: 5,
		main: 7,
		path: 'scripts/bundle-size.ts'
	});
	expect(String(g.def_hash).startsWith(size.def as string)).toBe(true);
	expect(size.source).toMatch(/^[0-9a-f]{12}$/);
	// The intent's own gate, at the version it proposes, is planned for it and nobody else.
	const mineRow = rows.find((x) => x.name === name(ownSeq.seq));
	expect(String(own.def_hash).startsWith(mineRow?.def as string)).toBe(true);
	const theirs = rowsOf((await run('gate.preview', { intent: other })) as Preview);
	expect(theirs.some((x) => x.name === name(ownSeq.seq))).toBe(false);
	expect(theirs.some((x) => x.name === name(gSeq.seq))).toBe(true);
});

test('gates:changed judges a local value as the judge judges the PR', async () => {
	const { judgeLocal } = await import('../scripts/gates-changed');
	const gate = { rule: '<= 10', tolerance: 0, baseline: 5, main: 7 };
	// Worse than the baseline but no worse than main: the PR's own change is judged.
	expect(judgeLocal(gate, 7)).toEqual({ limit: 7, pass: true });
	expect(judgeLocal(gate, 8).pass).toBe(false);
	expect(judgeLocal({ ...gate, main: null }, 6).pass).toBe(false);
	expect(judgeLocal(gate, 11).pass).toBe(false);
	expect(judgeLocal(gate, Number.NaN).pass).toBe(false);
});

test('bun run gates:changed is the local runner', () => {
	const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
	expect(pkg.scripts['gates:changed']).toBe('bun scripts/gates-changed.ts');
});
