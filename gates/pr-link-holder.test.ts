// I-204: a PR links to a claimed intent only from the session that holds its claim. Seen on I-196
// (2026-12-09): a worker held the claim, but #458, opened by another session that never claimed
// it, named I-196 in its title and the first gate run linked it (I-161), so the holder's own PR
// (#464) had no intent. Now the title link asks the PR's branch: while a claim on the intent runs,
// it links only a PR from the branch its holder set on the intent (intent.update branch, which no
// other session may write since I-201) and otherwise leaves a note on the intent saying why. An
// unclaimed intent links by title as before.
import { afterEach, expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';
import type { Forge } from '../api/forge';
import { bob, useBrain } from '../test/helpers/brain';

const { run, sql } = useBrain('pr-link-holder');

const claims = (pr: number): CiClaims => ({
	sha: 'd'.repeat(40),
	ref: `refs/pull/${pr}/merge`,
	pr,
	event: 'pull_request',
	runId: `run-${pr}`
});
const plan = async (pr: number) =>
	(await (await import('../api/ops')).runCiOp('gate.plan', {}, claims(pr))) as {
		intent: string | null;
	};

/** A fake GitHub that knows each PR's title and the branch it comes from. */
async function pulls(byPr: Record<number, { title: string; branch: string | null }>) {
	const forge: Partial<Forge> = {
		check: async () => {},
		pulls: async () => ({}),
		title: async (pr) => byPr[pr].title,
		branch: async (pr) => {
			const b = byPr[pr].branch;
			if (b == null) throw new Error('github unreachable');
			return b;
		}
	};
	(await import('../api/forge')).setForge(forge);
}
afterEach(async () => (await import('../api/forge')).setForge(null));

async function defined(title: string) {
	const i = await run('intent.create', { title });
	await sql(`UPDATE intent SET state = 'defined' WHERE id = $1`, [i.id]);
	const [{ seq }] = await sql(`SELECT seq FROM intent WHERE id = $1`, [i.id]);
	return { id: i.id as string, name: `I-${seq}` };
}
const prOf = async (id: string) =>
	(await sql(`SELECT pr_number FROM intent WHERE id = $1`, [id]))[0].pr_number;

test("another session's PR naming a claimed intent is not linked, and the intent says why", async () => {
	const i = await defined('Held by Ada');
	await run('intent.claim', { intent: i.id });
	await run('intent.update', { intent: i.id, branch: 'aven/ada' });
	await pulls({
		7001: { title: `Bob's build (${i.name})`, branch: 'aven/bob' },
		7002: { title: `Branch unknown (${i.name})`, branch: null }
	});
	expect((await plan(7001)).intent).toBeNull();
	expect((await plan(7002)).intent).toBeNull();
	expect(await prOf(i.id)).toBeNull();
	const notes = (await run('intent.get', { intent: i.id })).trace.map(
		(t: { title: string; description: string }) => `${t.title} | ${t.description}`
	);
	expect(notes).toContainEqual(
		expect.stringMatching(
			/^PR #7001 names this intent but was not linked \| .*aven\/ada.*aven\/bob/
		)
	);
	// Bob cannot make his branch the intent's either (I-201).
	await expect(run('intent.update', { intent: i.id, branch: 'aven/bob' }, bob)).rejects.toThrow(
		'claimed'
	);
});

test("the holder's PR, from the branch it set, is linked on its first run", async () => {
	const i = await defined('Ada builds it');
	await run('intent.claim', { intent: i.id });
	await run('intent.update', { intent: i.id, branch: 'aven/ada-2' });
	await pulls({ 7003: { title: `Ada's build (${i.name})`, branch: 'aven/ada-2' } });
	expect((await plan(7003)).intent).toBe(i.name);
	expect(await prOf(i.id)).toBe(7003);
});

test('a claimed intent with no branch set takes no PR by title; an unclaimed one still does', async () => {
	const held = await defined('Claimed, no branch yet');
	await run('intent.claim', { intent: held.id });
	const free = await defined('Nobody holds it');
	await pulls({
		7004: { title: `Too soon (${held.name})`, branch: 'aven/any' },
		7005: { title: `Free to link (${free.name})`, branch: 'aven/any' }
	});
	expect((await plan(7004)).intent).toBeNull();
	expect(await prOf(held.id)).toBeNull();
	expect((await plan(7005)).intent).toBe(free.name);
	expect(await prOf(free.id)).toBe(7005);
});
