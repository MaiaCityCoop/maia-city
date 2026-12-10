// G (I-109) A change to the maia mod ships only with a new version. 2026-12-08: Brain 4 (I-100)
// changed the mod's hooks but left plugin.json at 0.7.0, so every installed copy (kept by version)
// stayed without the brain and no session was briefed. Claude Code reinstalls a plugin when its
// version changes, so: when this change touches mods/maia, its version is higher than main's.
// I-297: the change is measured from the main commit it was made on (scripts/change-base.ts), so a
// mod change main made meanwhile never turns a PR red. I-301: a change that exactly undoes a commit
// main holds (scripts/change-base.ts revertedBy) may lower the version: a revert can always land.
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { changeBase, revertedBy } from '../scripts/change-base';

const MOD = 'mods/maia';
const MANIFEST = `${MOD}/.claude-plugin/plugin.json`;

function git(...args: string[]) {
	const r = spawnSync('git', args, { encoding: 'utf8' });
	return { ok: r.status === 0, out: r.stdout.trim() };
}

const semver = (v: string) => {
	const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
	expect(m, `plugin version ${v} is MAJOR.MINOR.PATCH`).not.toBeNull();
	return m!.slice(1).map(Number);
};
const newer = (a: number[], b: number[]) => {
	for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
	return false;
};
const versionAt = (ref: string) =>
	JSON.parse(ref ? git('show', `${ref}:${MANIFEST}`).out || '{}' : '{}').version as string;

test("a change to the mod carries a higher version than main's where the change began", () => {
	const base = changeBase();
	if (revertedBy('.', base)) return;
	const changed = git('diff', '--name-only', base, 'HEAD', '--', MOD, `:!${MANIFEST}`).out;
	const here = semver(JSON.parse(git('show', `HEAD:${MANIFEST}`).out).version);
	const there = semver(versionAt(base));
	if (!changed) {
		expect(newer(there, here), 'the mod is never older than its base on main').toBe(false);
		return;
	}
	expect(
		newer(here, there),
		`mods/maia changed (${changed.split('\n').join(', ')}) without raising the version above main's ${there.join('.')}`
	).toBe(true);
});

test('the shipped mod holds its hooks; live carries the rules and the brain (I-278, I-279)', () => {
	const files = git('ls-tree', '-r', '--name-only', 'HEAD', `${MOD}/hooks`).out.split('\n');
	expect(files).toContain(`${MOD}/hooks/register.tsx`);
	expect(files).not.toContain(`${MOD}/hooks/rules.ts`);
	expect(files).not.toContain(`${MOD}/hooks/brain.ts`);
});
