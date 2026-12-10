// I-272: signing reviews intents, not diffs. The release waiting in Proposal shows, per intent,
// the goal's First principles, its gate changes with their rules (a loosening flagged), the risky
// areas its merge touched (from the paths main's runner reports with state.merged), whether the
// change is quiet (tests and gates only), and its numbers: fix rounds, reverts, idea to proposal.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';
import { closeWork } from '../test/helpers/close-work';

let run: (name: string, input?: object) => Promise<any>;
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let ops: any;
let stop = async () => {};
const admin: User = { id: 'u-review', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-review-${process.pid}`
	});
	stop = local.stop;
	ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, admin);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
});
afterAll(() => stop());

const main = (sha: string): CiClaims => ({
	sha,
	ref: 'refs/heads/main',
	pr: null,
	event: 'push',
	branch: 'main',
	runId: `r-${sha.slice(0, 4)}`
});

const def = (source: string, more: object = {}) => ({
	title: 'Holds',
	runner: 'metric',
	spec: { path: `gates/review-${source.length}.ts` },
	rule: '<= 10',
	strength: 'measured',
	scope: 'global',
	source: { base64: Buffer.from(source).toString('base64') },
	...more
});

const PRINCIPLES = 'Cuts the old path. Unifies the rule in one place.';

/** An intent merged by PR `pr` with these paths, then in Proposal. */
async function merged(title: string, pr: number, sha: string, paths?: string[]) {
	const i = await run('intent.create', { title, state: 'working' });
	const goal = `## Goal\n\nDo it.\n\n## First principles\n\n${PRINCIPLES}\n\n## Touches\n\n- x`;
	await run('intent.update', { intent: i.id, goal, pr_number: pr });
	return { i, land: () => ci('state.merged', paths ? { pr, paths } : { pr }, main(sha)) };
}

test('the Proposal shows each intent principles, gate changes with rules, risk areas and numbers', async () => {
	const { activeGate } = await import('../test/helpers/active-gate');
	const kept = await activeGate(admin, def('// kept v1'));
	const dropped = await activeGate(admin, def('// dropped v1 .'));

	const sha = 'c'.repeat(40);
	const risky = await merged('Risky change', 9101, sha, [
		'api/access/capabilities.json',
		'db/migrations/env/20990101000000_x.sql',
		'.github/workflows/deploy.yml',
		'api/billing/polar.ts',
		'mods/maia/hooks.ts',
		'src/lib/Thing.svelte'
	]);
	await run('gate.define', def('// kept v2', { id: kept.id, intent: risky.i.id, rule: '<= 5' }));
	await run('gate.define', def('// brand new gate', { intent: risky.i.id, rule: '== 1' }));
	await run('gate.retire', { id: dropped.id, intent: risky.i.id });
	await run('trace.append', { intent: risky.i.id, kind: 'note', title: 'Fix round 1: lint' });
	await run('trace.append', { intent: risky.i.id, kind: 'note', title: 'Fix round 2: types' });
	await run('trace.append', {
		intent: risky.i.id,
		kind: 'note',
		title: 'Reverted on main: back to a worker'
	});
	await ci('gate.apply', { pr: 9101 }, main(sha));
	await risky.land();

	const quiet = await merged('Only tests', 9102, 'd'.repeat(40), [
		'gates/some.test.ts',
		'test/helpers/x.ts'
	]);
	await quiet.land();
	const unknown = await merged('No paths reported', 9103, 'e'.repeat(40));
	await unknown.land();

	for (const x of [risky, quiet, unknown]) {
		await closeWork(x.i.id);
		await run('intent.move', { intent: x.i.id, state: 'proposal' });
	}
	const { openRelease } = await import('../api/ops/release');
	await openRelease(ops.contextFor(admin), 'f'.repeat(40));
	const pending = await run('release.pending');
	const by = (id: string) => pending.intents.find((x: { id: string }) => x.id === id);

	const r = by(risky.i.id);
	expect(r.principles).toBe(PRINCIPLES);
	const gates = Object.fromEntries(r.gates.map((g: any) => [g.change, g]));
	expect(gates.changed).toMatchObject({ rule: '<= 5', prev_rule: '<= 10', loosens: false });
	expect(gates.new).toMatchObject({ rule: '== 1', prev_rule: null, loosens: false });
	expect(gates.retired).toMatchObject({ rule: null, prev_rule: '<= 10', loosens: true });
	expect(r.areas.sort()).toEqual(
		[
			'access',
			'billing',
			'database migrations',
			'maia mod and worker',
			'workflows and deploy'
		].sort()
	);
	expect(r.quiet).toBe(false);
	expect(r.numbers).toMatchObject({ fix_rounds: 2, reverts: 1 });
	expect(typeof r.numbers.idea_to_proposal_s).toBe('number');

	const q = by(quiet.i.id);
	expect([q.areas, q.quiet]).toEqual([[], true]);
	// No paths reported (an older runner, or a merge before I-272): unknown, never "safe".
	const u = by(unknown.i.id);
	expect([u.areas, u.quiet]).toEqual([null, false]);
});

test('risk areas are classified from paths in one place', async () => {
	const { riskAreas, isQuiet } = await import('../api/ops/release-review');
	expect(riskAreas(['api/config.ts', 'api/services/registry.ts'])).toEqual([
		'secrets and services'
	]);
	expect(riskAreas(['neon.ts', 'cloud/worker.md']).sort()).toEqual([
		'maia mod and worker',
		'workflows and deploy'
	]);
	expect(riskAreas(['src/lib/Board.svelte'])).toEqual([]);
	expect(isQuiet(['gates/a.test.ts', 'api/x.test.ts', 'test/y.ts'])).toBe(true);
	expect(isQuiet(['gates/a.test.ts', 'api/x.ts'])).toBe(false);
	expect(isQuiet([])).toBe(false);
});

test("main's runner reports the merge's paths, and the sign button shows the review", () => {
	expect(readFileSync('scripts/gate-runner.ts', 'utf8')).toMatch(/'state\.merged', \{ pr, paths/);
	// I-291: the card's rules live in release-card.ts; SignRelease.svelte draws them.
	const ui = ['src/lib/SignRelease.svelte', 'src/lib/release-card.ts']
		.map((f) => readFileSync(f, 'utf8'))
		.join('\n');
	for (const word of ['principles', 'loosens', 'areas', 'quiet', 'fix_rounds'])
		expect(ui).toContain(word);
});
