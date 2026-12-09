// G (I-123, I-218) Dreaming is always on and runs only in Claude sessions.
// Samuel, 2026-12-08: dreaming is not a setting; only via Claude sessions, never RedPill. So dream is
// no job a person switches: brain.jobs and brain.job_set know only own_hour and days_work, and the
// material always says enabled. One Claude session at a time takes a due dream (a lease): at most
// every 4 hours, at most 6 in any 24 hours, and only when something new has come in since the last
// one. Samuel, 2026-12-09 (I-218): a Claude reaching live through the claude.ai connector (client
// 'Claude': the Maia dreaming cloud task) may dream too, as Claude Code with the maia mod may. Any
// other agent (avenMAIA's RedPill model, Codex, a lookalike name) and any person is refused, and no
// server code takes a dream. The mod asks after a turn, while it holds no intent.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { may } from '../api/access';
import { ada, bob, useBrain } from '../test/helpers/brain';
import { dreamBrief, DREAM_EVERY_MS } from '../mods/maia/hooks/dream';

const { run, sql } = useBrain('dream');
const person = { ...ada, id: 'u-sam', name: 'Sam', agent: false, client: undefined };
const maia = { ...ada, id: 'u-maia', client: 'avenMAIA', session: 'avenmaia-1' };
const other = { ...ada, id: 'u-ada2', session: 's-ada-2' };

test('dreaming is not a setting: no switch, no limit, always enabled', async () => {
	const jobs = (await run('brain.jobs', {}, person)) as { job: string }[];
	expect(jobs.map((j) => j.job).sort()).toEqual(['days_work', 'own_hour']);
	await expect(
		run('brain.job_set', { job: 'dream', enabled: false, spend_limit_cents: 0 }, person)
	).rejects.toThrow(/bad_input/);
	expect((await run('brain.dream_material', { job: 'dream' })).enabled).toBe(true);
	const screens = readFileSync('src/lib/BrainScreens.svelte', 'utf8');
	expect(screens).not.toMatch(/through their agent/);
	expect(screens).toMatch(/Dreaming is always on/);
});

test('only a Claude session takes a dream: RedPill, Codex, lookalikes and people are refused', async () => {
	for (const who of [maia, bob, person, { ...ada, id: 'u-ette', client: 'Claudette' }])
		await expect(run('brain.dream_claim', {}, who)).rejects.toThrow(/claude_only/);
});

test('Claude Code and the claude.ai connector (client Claude) may both dream', () => {
	for (const client of ['Claude Code', 'Claude'])
		for (const op of ['brain.dream_claim', 'brain.dream_done'])
			expect(may({ ...ada, client } as never, op)).toBe(true);
});

test('one session at a time, every 4 hours, 6 in 24 hours, only when something is new', async () => {
	await run('brain.capture', { text: 'Something to dream about' });
	const first = await run('brain.dream_claim', {});
	expect(first.due).toBe(true);
	expect(Object.keys(first.material).sort()).toEqual(['beliefs', 'changes', 'fading', 'questions']);
	expect((await run('brain.dream_claim', {}, other)).reason).toBe('another session is dreaming');
	await run('brain.dream_done', { dream: first.dream });
	expect((await run('brain.dream_claim', {}, other)).reason).toBe('dreamt less than 4 hours ago');
	await sql(`UPDATE brain_dream SET started_at = started_at - interval '5 hours'`);
	await sql(`UPDATE brain_memory SET created_at = created_at - interval '6 hours'`);
	expect((await run('brain.dream_claim', {}, other)).reason).toBe(
		'nothing new since the last dream'
	);
	await run('brain.capture', { text: 'Something newer' });
	const second = await run('brain.dream_claim', {}, other);
	expect(second.due).toBe(true);
	await run('brain.dream_done', { dream: second.dream }, other);
	await sql(`DELETE FROM brain_dream`);
	for (let h = 5; h <= 10; h++)
		await sql(
			`INSERT INTO brain_dream (session, agent, person, started_at, finished_at)
			 VALUES ('s-old', 'Claude Code', 'Ada', now() - make_interval(hours => $1), now() - make_interval(hours => $1))`,
			[h]
		);
	await run('brain.capture', { text: 'Newest of all' });
	expect((await run('brain.dream_claim', {})).reason).toBe('six dreams in 24 hours');
});

test('no server code takes a dream, and the server calls no model for it', () => {
	const files = (dir: string): string[] =>
		readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
			e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []
		);
	const callers = files('api').filter(
		(f) => f !== 'api/ops/brain-jobs.ts' && /dream_claim/.test(readFileSync(f, 'utf8'))
	);
	expect(callers).toEqual([]);
	expect(readFileSync('api/ops/brain-jobs.ts', 'utf8')).not.toMatch(/from '\.\.\/ai'/);
});

test('the mod asks after a turn, holds no intent meanwhile, and briefs the dream', () => {
	const reg = readFileSync('mods/maia/hooks/register.tsx', 'utf8');
	expect(reg).toMatch(/on\('turn\.complete'[\s\S]*dreamTick\(\$\)/);
	expect(reg).toMatch(/async function dreamTick[\s\S]*read\(\$, claim\)[\s\S]*brain\.dream_claim/);
	expect(DREAM_EVERY_MS).toBe(4 * 3_600_000);
	const brief = dreamBrief({ dream: 'd1', material: { fading: [], questions: [] } });
	expect(brief).toMatch(/brain\.journal/);
	expect(brief).toMatch(/brain\.reflect/);
	expect(brief).toMatch(/brain\.dream_done[\s\S]*d1/);
});
