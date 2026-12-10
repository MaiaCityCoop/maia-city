// G (I-306) Gate results cannot be forged by the code they judge. Main needs no human review and
// live auto-merges, so the gates are the only control. Before: gate-runner.yml installed the commit
// under test with its scripts (package.json prepare) beside the results it would upload, the push
// job did so while holding id-token: write, and every gate ran as the runner's own user, able to
// read the runner's environment, rewrite gate-results/ or another gate's locked source.
// Now: installs of the commit never run scripts; every run of it goes through one sandbox
// (scripts/gate-sandbox.ts): another user per lane, no network, a clean environment, a checkout it
// cannot write; a canary proves the sandbox holds before anything is measured.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CANARY, INSTALL, sandboxCommand } from '../scripts/gate-sandbox';
import { inParallel } from '../scripts/pool';

type Step = {
	uses?: string;
	run?: string;
	with?: Record<string, string | boolean>;
	env?: Record<string, string>;
	'working-directory'?: string;
};
type Job = { permissions?: Record<string, string>; steps?: Step[] };
const wf = Bun.YAML.parse(readFileSync('.github/workflows/gate-runner.yml', 'utf8')) as {
	jobs: Record<string, Job>;
};
const steps = Object.entries(wf.jobs).flatMap(([job, j]) =>
	(j.steps ?? []).map((s) => ({ job, j, s }))
);
/** A step that runs the gate runner on the commit's workspace (it measures the commit). */
const measuresWs = (s: Step) => /gate-runner\.ts\b.*\bws\b/.test(s.run ?? '');

test('every install of the commit under test skips its scripts', () => {
	const installs = steps.filter(({ s }) => /\bbun (install|i)\b/.test(s.run ?? ''));
	const onWs = installs.filter(({ s }) => s['working-directory'] !== 'runner');
	expect(onWs.length).toBeGreaterThan(0);
	for (const { job, s } of onWs)
		expect({ job, run: s.run, ignores: /--ignore-scripts\b/.test(s.run ?? '') }).toEqual({
			job,
			run: s.run,
			ignores: true
		});
	expect(INSTALL).toContain('--ignore-scripts');
	// The runner installs older commits (blame) only through INSTALL.
	const runner = readFileSync('scripts/gate-runner.ts', 'utf8');
	expect(runner).not.toMatch(/'bun',\s*'install'/);
});

test('every step that runs the commit measures in the sandbox, token or not', () => {
	const measuring = steps.filter(({ s }) => measuresWs(s));
	expect(measuring.map(({ job }) => job).sort()).toEqual(['gates', 'measure']);
	for (const { job, j, s } of measuring) {
		expect({ job, sandbox: s.env?.MAIA_GATE_SANDBOX }).toEqual({ job, sandbox: '1' });
		// The token stays in the job only with the sandbox between it and the commit.
		if (j.permissions?.['id-token'] === 'write') expect(s.env?.MAIA_GATE_SANDBOX).toBe('1');
	}
});

test('no checkout the commit can read keeps a token in its git config', () => {
	for (const { job, s } of steps)
		if (s.uses?.startsWith('actions/checkout') && ['ws', 'runner'].includes(String(s.with?.path)))
			expect({ job, path: s.with?.path, persist: s.with?.['persist-credentials'] }).toEqual({
				job,
				path: s.with?.path,
				persist: false
			});
});

test('the sandbox drops to another user and group, without network, in its own view', () => {
	const strace = (c: string[]) => ['strace', '-o', '/t', ...c];
	const view = { ws: '/h/w', scratch: '/s', runner: { uid: 1001, gid: 118 }, hide: '/h' };
	const lane = { uid: 4242, gid: 4343 };
	const cmd = sandboxCommand(['bun', 'g.ts'], { lane, env: { PATH: '/bin' }, wrap: strace, view });
	expect(cmd.slice(0, 6)).toEqual(['sudo', '-n', 'unshare', '--net', '--mount', '--']);
	const script = cmd[cmd.indexOf('-c') + 1];
	// Loopback only, then the checkout mapped to the lane's user under a throwaway upper layer.
	expect(script).toStartWith('ip link set lo up && mount --bind -o "X-mount.idmap=');
	expect(script).toContain('mount -t overlay overlay');
	// The runner's home is an empty tmpfs in there, holding only the view.
	expect(script).toContain('mount -t tmpfs -o mode=0755 tmpfs "$7"');
	expect(script).toEndWith('exec "$@"');
	expect(cmd.slice(cmd.indexOf('sandbox') + 1, cmd.indexOf('strace'))).toEqual([
		'/h/w',
		'/s',
		'1001',
		'118',
		'4242',
		'4343',
		'/h'
	]);
	const drop = cmd.indexOf('setpriv');
	// strace runs as root, outside the drop: the user cannot touch what it records.
	expect(cmd.indexOf('strace')).toBeLessThan(drop);
	expect(cmd.slice(drop, drop + 5)).toEqual([
		'setpriv',
		'--reuid=4242',
		'--regid=4343',
		'--clear-groups',
		'--'
	]);
	expect(cmd.slice(drop + 5)).toEqual(['env', '-i', 'PATH=/bin', 'bun', 'g.ts']);
	// Only blame's local API keeps the network (smoke reaches it on localhost); still its own view.
	const served = sandboxCommand(['bun', 'api/dev.ts'], { lane, env: {}, view, network: true });
	expect(served.slice(0, 5)).toEqual(['sudo', '-n', 'unshare', '--mount', '--']);
});

test('the canary notices a run that is not sandboxed', () => {
	const out = mkdtempSync(join(tmpdir(), 'maia-canary-'));
	try {
		const r = spawnSync('bun', ['-e', CANARY], {
			env: { PATH: process.env.PATH ?? '', CANARY_OUT: out, CANARY_PID: String(process.pid) },
			timeout: 20_000
		});
		const said = String(r.stdout).trim().split('\n').at(-1) ?? '';
		// Unsandboxed it can write the results dir and read its parent's environment at least.
		expect(Number(said.replace('canary ', ''))).toBeGreaterThanOrEqual(2);
		expect(existsSync(join(out, 'canary'))).toBe(true);
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
});

test('no two runs in flight share a lane (a lane is a sandbox user)', async () => {
	const busy = new Set<number>();
	let clash = 0;
	const lanes = await inParallel(
		Array.from({ length: 24 }, (_, i) => i),
		4,
		async (i, lane) => {
			if (busy.has(lane)) clash++;
			busy.add(lane);
			await Bun.sleep(i % 3);
			busy.delete(lane);
			return lane;
		}
	);
	expect(clash).toBe(0);
	expect(new Set(lanes)).toEqual(new Set([0, 1, 2, 3]));
});
