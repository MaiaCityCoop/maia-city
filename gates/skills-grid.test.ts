// G (I-84) The Skills view is a grid. Samuel, 2026-12-08: the view listed all 111 gates under
// 'No skill yet'; he expects one tile per Skill (name, what it protects, how many gates and
// guidelines, pass state) and, on opening one, that Skill's gates and guidelines with a way back.
// gate.define takes the Skill, so a new gate does not land in 'No skill yet'.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input?: object) => Promise<any>;
let stop = async () => {};
const person = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-skillsgrid-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, person);
});
afterAll(() => stop());

const define = (title: string, skill?: string) =>
	run('gate.define', {
		title,
		runner: 'test',
		spec: { path: `gates/${title}.test.ts` },
		rule: '== 1',
		strength: 'tested',
		...(skill ? { skill } : {}),
		source: { base64: Buffer.from(`// ${title}`).toString('base64') }
	});

test('gate.define takes the Skill, so a new gate never lands without one', async () => {
	// No gate.activate: I-73 removes it; a defined gate shows in the library with its Skill.
	const g = await define('with-skill', 'Delivery');
	const lib = (await run('gate.library')) as { id: string; skill: string | null }[];
	expect(lib.find((x) => x.id === g.id)?.skill).toBe('Delivery');
	await expect(define('bad-skill', 'Misc')).rejects.toThrow(/bad_input/);
});

test('the view is a grid of Skill tiles; opening one shows its gates with a way back', () => {
	const lib = readFileSync('src/lib/GateLibrary.svelte', 'utf8');
	const grid = lib.slice(lib.indexOf('<div class="grid">'), lib.indexOf('<ul class="list">'));
	expect(grid.length).toBeGreaterThan(0);
	expect(grid).toMatch(/class="tile"/);
	expect(grid).toMatch(/data-state=\{stateOf\(group\.gates\)\}/);
	expect(grid).toMatch(/onclick=\{\(\) => onSkill\(group\.skill\)\}/);
	expect(grid).toMatch(/group\.line/);
	expect(grid).toMatch(/gate'? : 'gates'/);
	expect(grid).toMatch(/guideline'? : 'guidelines'/);
	expect(grid).not.toMatch(/class="row"/);
	// v2 (I-119): the way back is the round button at the bottom left. v3 (I-196): it is the shell's
	// bottom bar's, handed over with useShell; the open Skill is its gate list.
	const detail = lib.slice(lib.indexOf('<ul class="list">'));
	expect(lib).toMatch(/back: \{ to: 'skills', onclick: \(\) => onSkill\(null\) \}/);
	expect(detail).toMatch(/\{#each shown as g/);
	const page = readFileSync('src/routes/+page.svelte', 'utf8');
	expect(page).toMatch(/skill=\{route\.s\}/);
	expect(page).toMatch(/url\.searchParams\.set\('s', route\.s\)/);
});
