// G (I-161) An intent has its PR number before its PR's first gate run. Seen on #353 and #373
// (2026-12-08): the open-pr workflow opened the PR, its first gate run planned before anyone set
// pr_number on the intent, measured the old gate versions and failed, and the worker had to push
// again. Now the plan itself links them: a PR run that finds no intent with its number reads the
// PR's title, and the intent it names at the end ("... (I-123)") takes the PR when it is defined
// or working and has none yet; the plan then measures that intent's proposed gate versions on the
// very first run. A title naming nothing, an intent already on another PR, an idea or a GitHub
// that cannot be reached leave the plan as it was.
import { afterEach, expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';
import type { Forge } from '../api/forge';
import { intentOfTitle } from '../api/ops/intents';
import { useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('pr-first-plan');

const claims = (pr: number, runId: string): CiClaims => ({
	sha: 'c'.repeat(40),
	ref: `refs/pull/${pr}/merge`,
	pr,
	event: 'pull_request',
	runId
});
async function plan(pr: number, runId: string) {
	const ops = await import('../api/ops');
	return (await ops.runCiOp('gate.plan', {}, claims(pr, runId))) as {
		intent: string | null;
		gates: { gate_id: string; def_hash: string }[];
	};
}
/** A fake GitHub that knows each PR's title; null stands for GitHub out of reach. */
async function titles(byPr: Record<number, string | null>) {
	const { setForge } = await import('../api/forge');
	const forge: Partial<Forge> = {
		check: async () => {},
		pulls: async () => ({}),
		title: async (pr) => {
			const t = byPr[pr];
			if (t == null) throw new Error('github unreachable');
			return t;
		}
	};
	setForge(forge);
}
afterEach(async () => (await import('../api/forge')).setForge(null));

/** A defined intent with a newly proposed gate on it, and no PR yet. */
async function definedWithGate(title: string, state = 'defined') {
	const intent = await run('intent.create', { title });
	await sql(`UPDATE intent SET state = $2 WHERE id = $1`, [intent.id, state]);
	const gate = await run('gate.define', {
		intent: intent.id,
		title: `${title} holds`,
		runner: 'test',
		spec: { path: `gates/${intent.id}.test.ts` },
		rule: '== 1',
		strength: 'tested',
		source: { base64: Buffer.from(`// ${title}`).toString('base64') }
	});
	const [{ seq }] = await sql(`SELECT seq FROM intent WHERE id = $1`, [intent.id]);
	return { id: intent.id as string, seq: String(seq), gate: gate.id as string, def: gate.def_hash };
}
const prOf = async (id: string) =>
	(await sql(`SELECT pr_number, state FROM intent WHERE id = $1`, [id]))[0];

test('the title names its intent at the end, and only there', () => {
	expect(intentOfTitle('Automations: every mail flow (I-149)')).toBe('149');
	expect(intentOfTitle('Fix it (I-12)  ')).toBe('12');
	expect(intentOfTitle('Builds on (I-12) and more')).toBeNull();
	expect(intentOfTitle('No intent here')).toBeNull();
});

test("the first run links the PR its title names and measures the intent's proposed versions", async () => {
	const i = await definedWithGate('Linked by title');
	await titles({ 901: `Linked by title (I-${i.seq})` });
	const p = await plan(901, 'run-901');
	expect(p.intent).toBe(`I-${i.seq}`);
	expect(p.gates).toContainEqual(expect.objectContaining({ gate_id: i.gate, def_hash: i.def }));
	expect(await prOf(i.id)).toEqual({ pr_number: 901, state: 'working' });
	const { trace } = await run('intent.get', { intent: i.id });
	expect(trace.map((t: { title: string }) => t.title)).toContain('PR #901 linked by its title');
});

test('a title naming nothing, an intent on another PR, an idea or no GitHub link nothing', async () => {
	const taken = await definedWithGate('Already on a PR', 'working');
	await sql(`UPDATE intent SET pr_number = 950 WHERE id = $1`, [taken.id]);
	const idea = await definedWithGate('Still an idea', 'idea');
	const quiet = await definedWithGate('GitHub away');
	await titles({
		902: 'A chore with no intent',
		903: `Steals (I-${taken.seq})`,
		904: `Too early (I-${idea.seq})`,
		905: null
	});
	for (const [pr, runId] of [
		[902, 'run-902'],
		[903, 'run-903'],
		[904, 'run-904'],
		[905, 'run-905']
	] as const) {
		const p = await plan(pr, runId);
		expect(p.intent, `PR #${pr}`).toBeNull();
	}
	expect(await prOf(taken.id)).toEqual({ pr_number: 950, state: 'working' });
	expect(await prOf(idea.id)).toEqual({ pr_number: null, state: 'idea' });
	expect(await prOf(quiet.id)).toEqual({ pr_number: null, state: 'defined' });
	// The gate run on the linked PR keeps using pr_number, never asking GitHub again.
	await titles({});
	expect((await plan(950, 'run-950')).intent).toBe(`I-${taken.seq}`);
});
