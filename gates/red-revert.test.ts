// I-203: a revert PR that cannot land is closed and hands the fix back to its intent. Split from
// I-202: #461 (revert of #453) went red on its own gates and conflicted with main, and sat open
// with an auto-merge that never fires. A red main already moved its intent back to working (I-21),
// so the revert is the only thing left: the reconcile pass closes an open revert/* PR into main
// once its own ci or gates run has really failed or GitHub reports it conflicts with main (DIRTY),
// says why on the PR, and deletes its branch so the next red main can open a fresh revert
// (scripts/revert.ts skips while the branch exists). A run still going, a dropped run (re-run as
// before), a green revert and any other PR are left as they are.
import { expect, test } from 'bun:test';
import { dropArgs, reconcile, type Facts } from '../scripts/reconcile';

const MIN = 60_000;
const now = 1_000 * MIN;
const opts = { graceMs: 10 * MIN, hungMs: 45 * MIN };
const old = now - 60 * MIN;
const sha = (c: string) => c.repeat(40);
let id = 0;
const ran = (workflow: 'ci' | 'gates', s: string, conclusion: string | null = 'success') => ({
	id: ++id,
	workflow,
	sha: s,
	status: 'completed' as const,
	conclusion,
	created: old
});

/** Main is current; one open PR from `head`, with its ci and gates runs as given. */
function facts(head: string, runs: Facts['runs'], state = 'BLOCKED'): Facts {
	return {
		now,
		branches: [],
		prs: [{ number: 461, sha: sha('p'), at: old, base: 'main', head, state, opened: old }],
		runs,
		served: []
	};
}
const drops = (f: Facts) => reconcile(f, opts).filter((a) => a.do === 'drop');

test('a revert PR whose own gates or ci failed is dropped, and nothing else is done to it', () => {
	for (const failed of ['gates', 'ci'] as const) {
		const other = failed === 'gates' ? 'ci' : 'gates';
		const f = facts('revert/I-184', [ran(failed, sha('p'), 'failure'), ran(other, sha('p'))]);
		const actions = reconcile(f, opts);
		expect(actions).toEqual([{ do: 'drop', pr: 461, branch: 'revert/I-184', why: 'red' }]);
	}
});

test('a revert PR that conflicts with main is dropped, whatever its runs say', () => {
	const f = facts('revert/pr-453', [ran('ci', sha('p')), ran('gates', sha('p'))], 'DIRTY');
	expect(drops(f)).toEqual([{ do: 'drop', pr: 461, branch: 'revert/pr-453', why: 'conflict' }]);
	// Even with no runs at all: it is closed, not reopened.
	expect(reconcile(facts('revert/pr-453', [], 'DIRTY'), opts)).toEqual([
		{ do: 'drop', pr: 461, branch: 'revert/pr-453', why: 'conflict' }
	]);
});

test('a green, running or dropped-run revert and any other red PR are left as before', () => {
	expect(drops(facts('revert/I-184', [ran('ci', sha('p')), ran('gates', sha('p'))]))).toEqual([]);
	const running = { ...ran('gates', sha('p')), status: 'in_progress' as const, created: now };
	expect(drops(facts('revert/I-184', [ran('ci', sha('p')), running]))).toEqual([]);
	// A dropped run is re-run, never taken as a verdict.
	const cancelled = ran('gates', sha('p'), 'cancelled');
	expect(reconcile(facts('revert/I-184', [ran('ci', sha('p')), cancelled]), opts)).toEqual([
		{ do: 'rerun', run: cancelled.id }
	]);
	// Another branch's red or conflicting PR is its worker's to fix (I-60 leaves a failure alone).
	const red = facts(
		'aven/i-184',
		[ran('ci', sha('p')), ran('gates', sha('p'), 'failure')],
		'DIRTY'
	);
	expect(reconcile(red, opts)).toEqual([]);
	// A revert into another branch is no revert of main.
	const f = facts('revert/I-184', [ran('ci', sha('p')), ran('gates', sha('p'), 'failure')]);
	f.prs[0].base = 'next';
	expect(drops(f)).toEqual([]);
});

test('dropping closes the PR with a note naming the intent, and deletes its branch', () => {
	const red = dropArgs({ do: 'drop', pr: 461, branch: 'revert/I-184', why: 'red' }, 'o/r');
	expect(red.slice(0, 6)).toEqual(['pr', 'close', '461', '--repo', 'o/r', '--delete-branch']);
	const note = red[red.indexOf('--comment') + 1];
	expect(note).toMatch(/own checks failed/);
	expect(note).toMatch(/I-184 is back in working/);
	const dirty = dropArgs({ do: 'drop', pr: 7, branch: 'revert/pr-453', why: 'conflict' }, 'o/r');
	const said = dirty[dirty.indexOf('--comment') + 1];
	expect(said).toMatch(/conflicts with main/);
	expect(said).not.toMatch(/I-\d+ is back/);
});
