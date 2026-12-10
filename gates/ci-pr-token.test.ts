// G (I-384) A pull request's token can never move state. CI access is declared per runner group,
// keyed by the workflow, the event and the branch the verified OIDC token names (groups.json
// `runners`): the access model says what a run may do, not a check repeated in each op.
//   - a pull_request token holds only what a PR run needs: plan, read sources, report and reuse
//     verdicts for its own commit, end its run. Never a state.* op, never gate.apply.
//   - a merge-queue token adds only state.queue; each pushed branch holds only its own ops.
//   - the ops do not re-check the event or branch by hand (push_only, main_only, next_only).
//   - the billing runner identity is gone: billing-sync.yml no longer exists, so a token from a
//     file of that name is untrusted, and no runner holds a billing op.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { useBrain } from '../test/helpers/brain';

useBrain('ci-pr-token');

const access = () => import('../api/access');
const registry = () => import('../api/ops');

const sha = 'a'.repeat(40);
const pr = { sha, ref: 'refs/pull/7/merge', pr: 7, event: 'pull_request', runId: '1' } as const;
const queue = {
	sha,
	ref: `refs/heads/gh-readonly-queue/main/pr-7-${sha}`,
	pr: 7,
	event: 'merge_group',
	runId: '1'
} as const;
const push = (branch: 'main' | 'next' | 'live') =>
	({ sha, ref: `refs/heads/${branch}`, pr: null, event: 'push', runId: '1', branch }) as const;

/** What a PR run of the gate runner needs, and nothing more. */
const PR_RUN = [
	'gate.finish',
	'gate.plan',
	'gate.report',
	'gate.reports',
	'gate.reuse',
	'gate.source',
	'gate.sources'
];

const heldBy = async (ci: object) => {
	const { declared, authorizeCi } = await access();
	return Object.keys(declared())
		.filter((c) => {
			try {
				authorizeCi(ci as never, c);
				return true;
			} catch {
				return false;
			}
		})
		.sort();
};

test('a pull_request token holds only what a PR run needs', async () => {
	expect(await heldBy(pr)).toEqual(PR_RUN);
});

test('a pull_request token is refused every state op and gate activation, at the door', async () => {
	const { allOps, runCiOp } = await registry();
	const moving = allOps().filter(
		(o) =>
			o.capability.startsWith('state.') ||
			['gate.apply', 'ci.carry', 'ci.passed', 'stage.report', 'runtime.report'].includes(
				o.capability
			)
	);
	expect(moving.map((o) => o.name)).toContain('state.merged');
	for (const op of moving)
		await expect(runCiOp(op.name, {}, pr as never), op.name).rejects.toThrow('forbidden');
});

test('a merge-queue token adds only state.queue; each branch holds only its own state ops', async () => {
	expect(await heldBy(queue)).toEqual([...PR_RUN, 'state.queue'].sort());
	const state = async (b: 'main' | 'next' | 'live') =>
		(await heldBy(push(b))).filter((c) => !PR_RUN.includes(c));
	expect(await state('main')).toEqual([
		'gate.apply',
		'gate.divergence',
		'gate.revert',
		'stage.report',
		'state.last_green',
		'state.merged',
		'state.red',
		'state.sync'
	]);
	expect(await state('next')).toEqual([
		'ci.carry',
		'runtime.report',
		'stage.report',
		'state.advance',
		'state.candidates',
		'state.propose',
		'state.red_train',
		'state.sync'
	]);
	expect(await state('live')).toEqual([
		'stage.report',
		'state.advance',
		'state.candidates',
		'state.sync'
	]);
});

test('the ops do not re-check the event or branch by hand', () => {
	const src = ['api/ops/ci.ts', 'api/ops/sync.ts'].map((f) => readFileSync(f, 'utf8')).join('\n');
	for (const code of [
		'push_only',
		'main_only',
		'next_only',
		'next_or_live_only',
		'merge_queue_only'
	])
		expect(src, code).not.toContain(`'${code}'`);
});

test('the billing runner identity is gone', async () => {
	const groups = JSON.parse(readFileSync('api/access/groups.json', 'utf8'));
	expect(JSON.stringify(groups)).not.toContain('billing');
	expect(readFileSync('api/ci.ts', 'utf8')).not.toContain('billing-sync.yml');
	const { allOps } = await registry();
	const names = allOps().map((o) => o.name);
	expect(names).not.toContain('billing.sync');
	expect(names).not.toContain('billing.backfill');
});
