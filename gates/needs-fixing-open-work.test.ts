// G (I-225) The sweep wakes a worker for what needs it, not for its own open todos.
// Samuel, 2026-12-09: the first sweep labeled two PRs whose workers were still at work. Their judge
// was red only because their todos were open (0 failed, 0 not reported, N open), and each label woke
// a second session that found the claim held and stopped. A judge red for open work alone is the
// worker's own work in progress: it wakes a worker only once nothing was pushed for an hour, as a
// quiet draft does. A judge red for a failed or unreported gate, and any other failed check, still
// wakes it at once.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { needs, QUIET_MS, type PrFacts } from '../scripts/needs-fixing';

const pushedAt = '2026-12-09T15:50:00Z';
const busy = Date.parse('2026-12-09T16:05:00Z');
const quiet = Date.parse(pushedAt) + QUIET_MS + 1;
const pr = (o: Partial<PrFacts>): PrFacts => ({
	number: 511,
	draft: false,
	labels: [],
	mergeable: 'blocked',
	pushedAt,
	labeledAt: null,
	checks: [],
	changesRequested: false,
	intent: { name: 'I-206', held: false },
	...o
});
const judge = (title: string) => ({ name: 'maia judge', conclusion: 'failure', output: { title } });

test('a judge red only for open todos does not wake a busy worker', () => {
	for (const draft of [true, false])
		expect(
			needs(pr({ draft, checks: [judge('0 failed, 0 not reported, 4 open')] }), busy)
		).toBeNull();
});

test('it wakes the worker once nothing was pushed for an hour, draft or ready', () => {
	for (const draft of [true, false])
		expect(needs(pr({ draft, checks: [judge('0 failed, 0 not reported, 1 open')] }), quiet)).toBe(
			'its worker went quiet'
		);
});

test('a failed or unreported gate, or any other failed check, wakes it at once', () => {
	expect(needs(pr({ checks: [judge('1 failed, 0 not reported, 2 open')] }), busy)).toBe(
		'maia judge failure'
	);
	expect(needs(pr({ checks: [judge('0 failed, 3 not reported, 0 open')] }), busy)).toBe(
		'maia judge failure'
	);
	const ci = {
		name: 'ci',
		conclusion: 'failure',
		output: { title: '0 failed, 0 not reported, 1 open' }
	};
	expect(needs(pr({ checks: [ci] }), busy)).toBe('ci failure');
});

test('the sweep reads the title the judge writes', () => {
	expect(readFileSync('api/ops/ci.ts', 'utf8')).toContain(
		'`${failing.length} failed, ${missing.length} not reported, ${open.length} open`'
	);
});
