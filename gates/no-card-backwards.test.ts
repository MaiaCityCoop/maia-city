// I-106: a card never moves backwards unless its commits were reverted.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/* eslint-disable @typescript-eslint/no-explicit-any */
let stop = async () => {};
afterAll(() => stop());

test('a stale report moves nothing back, and a demoted card is restored', async () => {
	const { startLocal } = await import('../api/local');
	const filesDir = `/tmp/maia-forward-${process.pid}`;
	stop = (await startLocal({ dataDir: 'memory://', apiUrl: 'http://localhost:0', filesDir })).stop;
	const ops: any = await import('../api/ops');
	const db = (await import('../api/adapters')).getAdapters().db;
	const admin = { id: 'u-a', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
	const claims = {
		sha: 'b'.repeat(40),
		ref: 'refs/heads/main',
		pr: null,
		event: 'push',
		runId: '1'
	};
	const cards = ['live', 'shipping', 'proposal', 'merged'];
	const names: string[] = [];
	for (const state of cards) {
		const { id } = await ops.runOp('intent.create', { title: state }, admin);
		const [row] = await db.query('UPDATE intent SET state = $2 WHERE id = $1 RETURNING seq', [
			id,
			state
		]);
		names.push(`I-${(row as any).seq}`);
	}
	const sync = (next: boolean, live: boolean) =>
		ops.runCiOp(
			'state.sync',
			{ intents: names.map((name) => ({ name, sha: 'c'.repeat(40), next, live })), reverted: [] },
			claims
		);
	const states = async () => {
		const rows = await db.query(`SELECT 'I-' || seq AS name, state FROM intent ORDER BY seq`);
		return rows.filter((r: any) => names.includes(r.name)).map((r: any) => r.state);
	};
	await sync(false, false);
	expect(await states()).toEqual(cards);
	await sync(true, true);
	expect(await states()).toEqual(['live', 'live', 'live', 'live']);
	await sync(true, false);
	expect(await states()).toEqual(['live', 'live', 'live', 'live']);
});

test('an environment still deploying is behind its branch, and then nothing is reported', async () => {
	const { holds } = await import('../scripts/branch-intents');
	const dir = mkdtempSync(join(tmpdir(), 'maia-behind-'));
	const git = (...args: string[]) =>
		Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir })
			.stdout.toString()
			.trim();
	const commit = () => {
		git('commit', '--allow-empty', '--no-gpg-sign', '-qm', 'c');
		return git('rev-parse', 'HEAD');
	};
	git('init', '-q', '-b', 'live');
	const served = commit();
	expect(holds(dir, served, 'live')).toBe(true);
	const head = commit();
	expect(holds(dir, served, 'live')).toBe(false);
	expect(holds(dir, head, 'live')).toBe(true);
	expect(holds(dir, '0'.repeat(40), 'live')).toBe(false);
	expect(await Bun.file('scripts/gate-runner.ts').text()).toContain('holds(WS');
});
