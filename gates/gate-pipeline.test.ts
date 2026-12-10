// I-14: a gate change travels with its intent's PR and takes effect when that PR merges.
// v2 (I-379): a red main's hand-back keeps them; the landing of the revert undoes them.
import { expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';
import { activeGate } from '../test/helpers/active-gate';
import { closeWork } from '../test/helpers/close-work';
import { b64, claims, gateDef } from '../test/helpers/fixtures';
import { useLocal } from '../test/helpers/local';

const admin: User = { id: 'u-a', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
const local = useLocal('pipeline', { as: admin });

test('a proposed change is measured on its PR only, applied at merge, undone when red', async () => {
	const { run, ctx } = local;
	const sha = 'b'.repeat(40);
	const main = claims.main(sha, { runId: '1' });
	const pr = (n: number) => claims.pr(n, sha, { runId: '1' });
	const ci = (name: string, input: object, with_: CiClaims = main) => local.ci(name, input, with_);
	const def = (source: string, more: object = {}) =>
		gateDef('gates/x.test.ts', {
			title: 'Holds',
			scope: 'global',
			source: { base64: b64(source) },
			...more
		});
	// v2 (I-73): fixtures become active the one way there is, through a merged intent.
	const global = (source: string) => activeGate(admin, def(source));
	const changed = await global('// v1');
	const dropped = await global('// old');

	const i = await run('intent.create', { title: 'Stricter' });
	const goal = '## First principles\nKeep.';
	await run('intent.update', { intent: i.id, goal, research: 'Why.', pr_number: 7 });
	await run('todo.add', { intent: i.id, title: 'Ship' });
	const v2 = await run('gate.define', def('// v2', { id: changed.id, intent: i.id }));
	const added = await run('gate.define', def('// new', { intent: i.id }));
	await run('gate.retire', { id: dropped.id, intent: i.id });
	await run('intent.move', { intent: i.id, state: 'working' });
	await expect(
		run('gate.define', def('// v2', { id: changed.id, intent: i.id, rule: '>= 0' }))
	).rejects.toThrow('looser_rule');

	const plan = async (with_: CiClaims) =>
		Object.fromEntries(
			(await ci('gate.plan', {}, with_)).gates.map((g: any) => [g.gate_id, g.def_hash])
		);
	const before = { [changed.id]: changed.def_hash, [dropped.id]: dropped.def_hash };
	const after = { [changed.id]: v2.def_hash, [added.id]: added.def_hash };
	expect(await plan(pr(7))).toEqual(after);
	expect(await plan(pr(8))).toEqual(before);
	expect(await plan(main)).toEqual(before);
	// Nobody is asked to approve it on the side.
	expect((await run('decision.list')).gates).toBeUndefined();

	const report = { gate_id: changed.id, def_hash: v2.def_hash, value: 1 };
	expect((await ci('gate.report', report, pr(7))).pass).toBe(true);
	await expect(ci('gate.report', report, pr(8))).rejects.toThrow('stale_def');

	await ci('gate.apply', { pr: 7 });
	expect(await plan(main)).toEqual(after);
	await ci('state.merged', { pr: 7 });

	const { openRelease } = await import('../api/ops/release');
	await closeWork(i.id);
	await run('intent.move', { intent: i.id, state: 'proposal' });
	await openRelease(ctx, sha);
	const shown = (await run('release.pending')).intents[0].gates.map((g: any) => g.change);
	expect(shown.sort()).toEqual(['changed', 'new', 'retired']);

	// I-379: the hand-back keeps the versions while the code is on main; the revert's landing
	// (gate.revert, keyed by the merge commit) puts them back.
	await ci('state.red', { pr: 7, sha, gates: ['G-1'] });
	expect(await plan(main)).toEqual(after);
	await ci('gate.revert', { shas: [sha] });
	expect(await plan(main)).toEqual(before);

	expect(await Bun.file('scripts/gate-runner.ts').text()).toContain("'gate.apply'");
});
