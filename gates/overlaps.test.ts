// G (I-62) Overlapping work is caught when it is defined, not at merge. Seen 2026-12-07: I-11 and
// I-56 both built the promotion; several PRs touched the same files and sent each other back.
// The goal lists the files an intent will touch (## Touches). The session that holds an idea's
// claim cannot define it without that list, and no one can define an idea whose list overlaps an
// intent in defined or working unless the goal names that intent (how it builds on it).
// intent.overlaps shows the overlaps before anyone moves.
import { afterAll, beforeAll, expect, test } from 'bun:test';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let runOp: (name: string, input: unknown, user: any) => Promise<any>;
let stop = async () => {};
const ada = { id: 'u-ovl-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
const run = (name: string, input: unknown) => runOp(name, input, ada);

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-overlaps-${process.pid}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
});
afterAll(() => stop());

const touches = (...paths: string[]) =>
	`\n\n## Touches\n\n${paths.map((p) => `- \`${p}\``).join('\n')}`;
const goal = (more = '') => `g\n\n## First principles\n\nCuts nothing.${more}`;
const refused = (p: Promise<unknown>) =>
	p.then(
		() => null,
		(e: Error) => e.message
	);

/** An idea with everything intent.move needs, and the given goal. */
async function idea(title: string, g: string) {
	const i = await run('intent.create', { title });
	const gate = await run('gate.define', {
		title: `${title} gate`,
		runner: 'test',
		strength: 'tested',
		spec: { path: 'gates/x.test.ts' },
		rule: '== 1',
		source: { base64: Buffer.from(title).toString('base64') }
	});
	await run('intent.require', { intent: i.id, gate: gate.id });
	await run('intent.update', { intent: i.id, research: 'r', goal: g });
	await run('todo.add', { intent: i.id, title: 't' });
	const name = (await run('intent.get', { intent: i.id })).name as string;
	return { id: i.id as string, name };
}
const claimed = async (title: string, g: string) => {
	const i = await idea(title, g);
	await run('intent.delegate', { intent: i.id, to: 'claude' });
	await run('intent.claim', { intent: i.id });
	return i;
};

test('the claim holder cannot define an idea without the files it will touch', async () => {
	const i = await claimed('No file list', goal());
	expect(await refused(run('intent.move', { intent: i.id, state: 'defined' }))).toMatch(
		/not_defined.*touches/i
	);
	await run('intent.update', { intent: i.id, goal: goal(touches('docs/a.md')) });
	await run('intent.move', { intent: i.id, state: 'defined' });
	expect((await run('intent.get', { intent: i.id })).state).toBe('working');
});

test('an overlap with work in flight is refused, naming the intent and the path', async () => {
	const first = await claimed(
		'Builds the promotion',
		goal(touches('api/ops/ci.ts', 'scripts/promote.ts'))
	);
	await run('intent.move', { intent: first.id, state: 'defined' });
	const second = await claimed('Also builds the promotion', goal(touches('scripts/promote.ts')));
	const why = await refused(run('intent.move', { intent: second.id, state: 'defined' }));
	expect(why).toContain('overlaps');
	expect(why).toContain(first.name);
	expect(why).toContain('scripts/promote.ts');
});

test('a folder overlaps the files under it', async () => {
	const a = await claimed('Owns the ops folder', goal(touches('mods/maia/')));
	await run('intent.move', { intent: a.id, state: 'defined' });
	const b = await claimed('Touches one op', goal(touches('mods/maia/hooks/board.ts')));
	expect(await refused(run('intent.move', { intent: b.id, state: 'defined' }))).toContain(a.name);
});

test('naming the intent it builds on lets the definition through', async () => {
	const base = await claimed('The base', goal(touches('src/lib/IntentBoard.svelte')));
	await run('intent.move', { intent: base.id, state: 'defined' });
	const next = await claimed(
		'Builds on the base',
		goal(`\n\nBuilds on ${'BASE'} once it lands.${touches('src/lib/IntentBoard.svelte')}`)
	);
	expect(await refused(run('intent.move', { intent: next.id, state: 'defined' }))).toContain(
		'overlaps'
	);
	await run('intent.update', {
		intent: next.id,
		goal: goal(`\n\nBuilds on ${base.name} once it lands.${touches('src/lib/IntentBoard.svelte')}`)
	});
	await run('intent.move', { intent: next.id, state: 'defined' });
	expect((await run('intent.get', { intent: next.id })).state).toBe('working');
});

test('intent.overlaps shows them before anyone moves; unrelated files do not count', async () => {
	const held = await claimed('Holds the judge', goal(touches('api/judge.ts')));
	await run('intent.move', { intent: held.id, state: 'defined' });
	const draft = await idea('Wants the judge', goal(touches('api/judge.ts', 'README.md')));
	const o = await run('intent.overlaps', { intent: draft.id });
	expect(o.touches).toEqual(['api/judge.ts', 'README.md']);
	const hit = o.overlaps.find((x: { intent: string }) => x.intent === held.name);
	expect(hit.paths).toEqual(['api/judge.ts']);
	expect(hit.named).toBe(false);
	const free = await idea('Elsewhere', goal(touches('static/robots.txt')));
	expect((await run('intent.overlaps', { intent: free.id })).overlaps).toEqual([]);
});

test('without a claim, defining stays as before when no files are listed', async () => {
	const i = await idea('Defined by a person', goal());
	await run('intent.move', { intent: i.id, state: 'defined' });
	expect((await run('intent.get', { intent: i.id })).state).toBe('defined');
});
