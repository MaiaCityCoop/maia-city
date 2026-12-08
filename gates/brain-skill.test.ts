// v2 (I-130): more Skills follow Brain.
// G (I-103) A seventh Skill, Brain, holds every Brain gate and guideline. A gate under gates/brain*
// or required by a Brain intent ("Brain <n>: ...") is in Brain and in no other Skill, the brain's
// security gates included (one Skill per gate): gate.define puts it there when no Skill is given
// and refuses another, gate.skill refuses to move it out, and the migration moved the ones before.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { SKILLS } from '../src/lib/skills';

/* eslint-disable @typescript-eslint/no-explicit-any */
let run: (name: string, input?: object) => Promise<any>;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let stop = async () => {};
const person = {
	id: 'u-ada',
	name: 'Ada',
	role: 'admin',
	liveRole: 'admin',
	agent: false
} as const;
const BRAIN = '5b0e6a1e-3c7d-4f2a-9e01-000000000007';

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-brainskill-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, person);
	const db = (await import('../api/adapters')).getAdapters().db;
	sql = (q, p = []) => db.query(q, p);
});
afterAll(() => stop());

const define = (path: string, extra: object = {}) =>
	run('gate.define', {
		title: path,
		runner: 'test',
		spec: { path },
		rule: '== 1',
		strength: 'tested',
		source: { base64: Buffer.from(`// ${path}`).toString('base64') },
		...extra
	});
const skillOf = async (id: string) =>
	(await run('gate.library')).find((g: { id: string }) => g.id === id)?.skill;

test('Brain is the seventh Skill, with its fixed UUID and a line', async () => {
	expect(SKILLS[6]).toBe('Brain');
	const [row] = await sql('SELECT id, position, line FROM skill WHERE name = $1', ['Brain']);
	expect([row.id, row.position, row.line.length > 20]).toEqual([BRAIN, 7, true]);
	// The Skills view reads each Skill's line from the table, with its gates.
	const g = await define('gates/brain-line.test.ts');
	const lib = (await run('gate.library')).find((x: { id: string }) => x.id === g.id);
	expect(lib.skill_line).toBe(row.line);
});

test('a gate under gates/brain* lands in Brain and nowhere else', async () => {
	const g = await define('gates/brain-x.test.ts');
	expect(await skillOf(g.id)).toBe('Brain');
	await expect(define('gates/brain-y.test.ts', { skill: 'Security' })).rejects.toThrow(/bad_input/);
	await expect(run('gate.skill', { gate: g.id, skill: 'Security' })).rejects.toThrow(/bad_input/);
	await run('gate.skill', { gate: g.id, skill: 'Brain' });
	expect(await skillOf(g.id)).toBe('Brain');
});

test('a gate a Brain intent requires is in Brain; other intents keep their choice', async () => {
	const brain = await run('intent.create', { title: 'Brain 9: a test of the Skill' });
	const g = await define('gates/wake-z.test.ts', { intent: brain.id });
	expect(await skillOf(g.id)).toBe('Brain');
	await expect(run('gate.skill', { gate: g.id, skill: 'Security' })).rejects.toThrow(/bad_input/);
	const other = await run('intent.create', { title: 'Not about the brain' });
	const h = await define('gates/other-z.test.ts', { intent: other.id, skill: 'Security' });
	expect(await skillOf(h.id)).toBe('Security');
	await run('gate.skill', { gate: h.id, skill: 'Brain' });
	expect(await skillOf(h.id)).toBe('Brain');
});

test('the migration moves the Brain gates that were there before it', async () => {
	const g = await define('gates/other-old.test.ts', { skill: 'Security' });
	await sql(`UPDATE gate SET spec = '{"path":"gates/brain-old.test.ts"}' WHERE id = $1`, [g.id]);
	const file = readFileSync('db/migrations/env/20261208070100_brain_skill.sql', 'utf8');
	for (const statement of file.split(/;\s*\n/).filter((x) => x.replace(/--.*$/gm, '').trim()))
		await sql(statement);
	expect(await skillOf(g.id)).toBe('Brain');
	expect((await sql('SELECT count(*)::int AS n FROM skill'))[0].n).toBe(SKILLS.length);
});
