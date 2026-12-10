// I-106: a card never moves backwards unless its commits were reverted.
import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { User } from '../api/identity';
import { claims } from '../test/helpers/fixtures';
import { useLocal } from '../test/helpers/local';

const admin: User = { id: 'u-a', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
const { run, ci, sql } = useLocal('forward', { as: admin });

test('a stale report moves nothing back, and a demoted card is restored', async () => {
	const main = claims.main('b'.repeat(40), { runId: '1' });
	const cards = ['live', 'shipping', 'proposal', 'merged'];
	const names: string[] = [];
	for (const state of cards) {
		const { id } = await run('intent.create', { title: state });
		const [row] = await sql('UPDATE intent SET state = $2 WHERE id = $1 RETURNING seq', [
			id,
			state
		]);
		names.push(`I-${(row as any).seq}`);
	}
	const sync = (next: boolean, live: boolean) =>
		ci(
			'state.sync',
			{ intents: names.map((name) => ({ name, sha: 'c'.repeat(40), next, live })), reverted: [] },
			main
		);
	const states = async () => {
		const rows = await sql(`SELECT 'I-' || seq AS name, state FROM intent ORDER BY seq`);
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
