// I-83: an intent's delivered state is what the branches contain, whatever events were missed.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeWork } from '../test/helpers/close-work';

/* eslint-disable @typescript-eslint/no-explicit-any */
let stop = async () => {};
afterAll(() => stop());

const dir = mkdtempSync(join(tmpdir(), 'maia-history-'));
const git = (...args: string[]) => {
	const p = Bun.spawnSync(
		['git', '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args],
		{ cwd: dir }
	);
	if (p.exitCode !== 0) throw new Error(p.stderr.toString());
	return p.stdout.toString().trim();
};
const commit = (...message: string[]) => {
	git('commit', '--allow-empty', '-q', ...message.flatMap((m) => ['-m', m]));
	return git('rev-parse', 'HEAD');
};

test('states follow the branches, and a second sync changes nothing', async () => {
	const { startLocal } = await import('../api/local');
	const filesDir = `/tmp/maia-sync-${process.pid}`;
	stop = (await startLocal({ dataDir: 'memory://', apiUrl: 'http://localhost:0', filesDir })).stop;
	const ops: any = await import('../api/ops');
	const { branchReport } = await import('../scripts/branch-intents');
	const admin = { id: 'u-a', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
	const run = (name: string, input: object = {}): any => ops.runOp(name, input, admin);

	const make = async (title: string, state: string) => {
		const { id } = await run('intent.create', {
			title,
			goal: '## First principles\nKeep.',
			research: 'Why.'
		});
		await run('todo.add', { intent: id, title: 't' });
		const source = { base64: Buffer.from(title).toString('base64') };
		const spec = { path: 'gates/x.test.ts' };
		const g = await run('gate.define', {
			title,
			runner: 'test',
			spec,
			rule: '== 1',
			strength: 'tested',
			source
		});
		await run('intent.require', { intent: id, gate: g.id });
		await closeWork(id);
		await run('intent.move', { intent: id, state });
		const name = (await run('intent.list')).find((i: any) => i.id === id).name as string;
		return { id, name };
	};
	const lost = await make('Live, but a run cleared it', 'merged');
	const one = await make('Folded one', 'working');
	const two = await make('Folded two', 'working');
	const reverted = await make('Reverted', 'merged');
	const bounced = await make('Sent back although delivered', 'working');
	const paper = await make('No commits at all', 'live');
	await run('intent.delegate', { intent: bounced.id, to: 'claude' });

	git('init', '-q', '-b', 'main');
	commit(`Shipped (${lost.name}) (#1)`);
	commit(`Sent back (${bounced.name}) (#2)`);
	git('branch', 'live');
	commit(`Two in one (${one.name}) (#3)`, `Intent: ${two.name}`);
	const bad = commit(`Bad (${reverted.name}) (#4)`);
	commit(`Revert "Bad (${reverted.name}) (#4)" (#5)`, `This reverts commit ${bad}.`);
	git('branch', 'next');

	const report = branchReport(dir, { main: 'main', next: 'next', live: 'live' });
	const claims = {
		sha: 'b'.repeat(40),
		ref: 'refs/heads/main',
		pr: null,
		event: 'push',
		runId: '1'
	};
	await ops.runCiOp('state.sync', report, claims);

	const state = async (i: { id: string }) => (await run('intent.get', { intent: i.id })).state;
	expect(await state(lost)).toBe('live');
	expect(await state(one)).toBe('merged');
	expect(await state(two)).toBe('merged');
	expect(await state(reverted)).toBe('working');
	expect(await state(bounced)).toBe('live');
	expect(await state(paper)).toBe('live');

	// A delivered intent is never offered to a worker.
	const back = await run('intent.get', { intent: bounced.id });
	expect(back.delegate_to).toBeNull();
	await expect(run('intent.claim', { intent: bounced.id })).rejects.toThrow('not_claimable');
	expect((await run('intent.get', { intent: reverted.id })).delegate_to).toBe('claude');

	expect((await ops.runCiOp('state.sync', report, claims)).moved).toEqual([]);
	expect(await Bun.file('scripts/gate-runner.ts').text()).toContain("'state.sync'");
});
