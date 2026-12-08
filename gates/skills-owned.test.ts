// I-130: Stories and Billing are Skills, and a gate of theirs (by its path) is in them only.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { SKILLS } from '../src/lib/skills';
import { ada, useBrain } from '../test/helpers/brain';

const app = useBrain('owned');
const sam = { ...ada, agent: false, client: null };
const run = (name: string, input: object = {}) => app.run(name, input, sam);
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

const OWNED = {
	'gates/content-x.test.ts': 'Stories',
	'gates/stories-x.test.ts': 'Stories',
	'gates/zernio-x.test.ts': 'Stories',
	'gates/billing-x.test.ts': 'Billing',
	'gates/billing.test.ts': 'Billing'
};

test('a Stories or Billing gate lands in its Skill and nowhere else', async () => {
	expect(SKILLS.slice(7)).toEqual(['Stories', 'Billing']);
	for (const [path, skill] of Object.entries(OWNED)) {
		const g = await define(path);
		expect(await skillOf(g.id)).toBe(skill);
		await expect(run('gate.skill', { gate: g.id, skill: 'Security' })).rejects.toThrow(/bad_input/);
	}
	await expect(define('gates/billing-y.test.ts', { skill: 'Stories' })).rejects.toThrow(
		/bad_input/
	);
});

test('the migration moves the gates that were there before it', async () => {
	const g = await define('gates/other.test.ts', { skill: 'Security' });
	const set = `UPDATE gate SET spec = '{"path":"gates/billing-old.test.ts"}' WHERE id = $1`;
	await app.sql(set, [g.id]);
	const file = readFileSync('db/migrations/env/20261208170000_skills_owned.sql', 'utf8');
	for (const statement of file.split(/;\s*\n/).filter((x) => x.replace(/--.*$/gm, '').trim()))
		await app.sql(statement);
	expect(await skillOf(g.id)).toBe('Billing');
});
