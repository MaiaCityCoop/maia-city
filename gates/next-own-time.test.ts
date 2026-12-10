// I-242: the next stage is gated on its own time, not Neon's switch. G-126 (next stage <= 60 s)
// was red 46 of its last 50 verdicts at 61-82 s, while Neon keeps the old function version
// answering 10-115 s after a deploy completes (I-160). On the last 10 next deploys (2026-12-10)
// the stage took 36-170 s, the switch 12-114 s, and the stage minus the switch 22-32 s (twice
// about 90 s, where the deploy queued behind the previous one). So the deploy marks the moment
// neon deploy completes with a commit status, the runner measures the switch from there to the
// first /health that serves the commit, and stage.report on next judges the stage minus the
// switch. The switch is recorded beside it, not gated. G-126 is retired for a 45 s gate.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';
import { activeGate } from '../test/helpers/active-gate';

let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
const admin: User = { id: 'u-own', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-own-time-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
});
afterAll(() => stop());

let n = 0;
const push = (branch: 'main' | 'next' | 'live'): CiClaims => ({
	sha: (++n).toString(16).padStart(40, 'c'),
	ref: `refs/heads/${branch}`,
	pr: null,
	event: 'push',
	branch,
	runId: `own-${n}`
});
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test("next is judged on the stage minus Neon's switch, and both are named", async () => {
	await activeGate(admin, {
		title: "The next stage's own time",
		runner: 'duration',
		strength: 'measured',
		scope: 'global',
		spec: { path: 'stage/next' },
		rule: '<= 45',
		source: { base64: Buffer.from('Our part of the next stage, in seconds.').toString('base64') }
	});
	const r = await ci('stage.report', { seconds: 74, switch: 44 }, push('next'));
	expect([r.stage, r.seconds, r.stage_seconds, r.switch]).toEqual(['next', 30, 74, 44]);
	expect(r.verdicts.map((v: { value: number; pass: boolean }) => [v.value, v.pass])).toEqual([
		[30, true]
	]);
	// A switch the runner could not measure counts as ours: the whole stage is judged.
	const whole = await ci('stage.report', { seconds: 40 }, push('next'));
	expect([whole.seconds, whole.switch]).toEqual([40, 0]);
	// Never below one second, whatever the switch.
	expect((await ci('stage.report', { seconds: 20, switch: 90 }, push('next'))).seconds).toBe(1);
});

test('only next has a switch to subtract', async () => {
	for (const branch of ['main', 'live'] as const)
		await expect(ci('stage.report', { seconds: 50, switch: 10 }, push(branch))).rejects.toThrow(
			'switch_next_only'
		);
	await expect(ci('stage.report', { seconds: 50, switch: -1 }, push('next'))).rejects.toThrow();
});

test("the switch runs from the deploy's status to the first /health that serves the commit", async () => {
	const { deployedAt, neonSwitch, DEPLOYED } = await import('../scripts/neon-switch');
	const at = (s: string) => `2026-12-10T06:${s}Z`;
	const statuses = [
		{ context: DEPLOYED, created_at: at('10:30'), creator: { login: 'someone' } },
		{ context: DEPLOYED, created_at: at('10:03'), creator: { login: 'github-actions[bot]' } },
		{ context: 'maia ci', created_at: at('10:01'), creator: { login: 'github-actions[bot]' } },
		{ context: DEPLOYED, created_at: at('09:50'), creator: { login: 'github-actions[bot]' } }
	];
	// Only the Actions bot's newest mark counts.
	expect(deployedAt(statuses)).toBe(Date.parse(at('10:03')) / 1000);
	expect(deployedAt(statuses.slice(2, 3))).toBeUndefined();
	const deployed = Date.parse(at('10:03')) / 1000;
	expect(neonSwitch({ deployed, served: deployed + 44.4, stageStarted: deployed - 40 })).toBe(44);
	// A stage that starts after the deploy completed (a re-run) counts only its own wait.
	expect(neonSwitch({ deployed, served: deployed + 50, stageStarted: deployed + 45 })).toBe(5);
	// Served before the mark, or no mark at all: nothing to subtract.
	expect(neonSwitch({ deployed, served: deployed - 3, stageStarted: deployed - 40 })).toBe(0);
	expect(neonSwitch({ deployed: undefined, served: deployed, stageStarted: 0 })).toBe(0);
});

test('the deploy marks neon deploy done, and the next runner reports the switch', () => {
	const action = read('.github/actions/deploy-env/action.yml');
	const deploy = action.indexOf('- name: Deploy services');
	const mark = action.indexOf("- name: Mark Neon's deploy done");
	expect(mark).toBeGreaterThan(deploy);
	expect(mark).toBeLessThan(action.indexOf('- name: Health check'));
	const step = action.slice(mark, action.indexOf('\n    - name:', mark + 1));
	expect(step).toContain('/statuses/${{ github.sha }}');
	expect(step).toContain('neon/deployed');
	expect(read('.github/workflows/deploy.yml')).toMatch(/\n {2}statuses: write\n/);
	const wf = read('.github/workflows/gate-runner.yml');
	const job = wf.slice(wf.indexOf('name: gates (push)'), wf.indexOf('\n  revert:'));
	expect(job).toMatch(/\n {6}statuses: read\n/);
	const runner = read('scripts/gate-runner.ts');
	expect(runner).toMatch(/'stage\.report', \{ seconds, switch: /);
	expect(runner).toMatch(/from '\.\/neon-switch'/);
});
