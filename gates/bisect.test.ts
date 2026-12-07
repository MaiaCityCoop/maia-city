// G-20 (I-10) A red main finds the intent that broke it: binary search over main's merge
// commits between the last green commit and the red one, in about log2(n) checks.
import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const git = (dir: string, ...args: string[]) => {
	const p = Bun.spawnSync(['git', ...args], {
		cwd: dir,
		env: {
			PATH: process.env.PATH ?? '',
			HOME: dir,
			GIT_AUTHOR_NAME: 't',
			GIT_AUTHOR_EMAIL: 't@t',
			GIT_COMMITTER_NAME: 't',
			GIT_COMMITTER_EMAIL: 't@t'
		}
	});
	if (p.exitCode !== 0) throw new Error(p.stderr.toString());
	return p.stdout.toString().trim();
};

/** A main with one squash commit per PR; PR `bad` adds the file that breaks the suite. */
function repo(prs: number, bad: number | null) {
	const dir = mkdtempSync(join(tmpdir(), 'maia-bisect-'));
	git(dir, 'init', '-q', '-b', 'main');
	writeFileSync(join(dir, 'a.txt'), '0');
	git(dir, 'add', '.');
	git(dir, 'commit', '-qm', 'Start');
	const shas = [git(dir, 'rev-parse', 'HEAD')];
	for (let n = 1; n <= prs; n++) {
		writeFileSync(join(dir, 'a.txt'), String(n));
		if (n === bad) writeFileSync(join(dir, 'broken'), '1');
		git(dir, 'add', '.');
		git(dir, 'commit', '-qm', `Change ${n} (#${100 + n})`);
		shas.push(git(dir, 'rev-parse', 'HEAD'));
	}
	return { dir, shas };
}

test('finds the first red commit and its PR in about log2(n) checks', async () => {
	const { findGuilty } = await import('../scripts/bisect');
	const { dir, shas } = repo(16, 11);
	const checked: string[] = [];
	const guilty = await findGuilty({
		dir,
		good: shas[0],
		bad: shas[16],
		check: async (sha: string) => {
			checked.push(sha);
			git(dir, 'checkout', '-qf', sha);
			return !(await Bun.file(join(dir, 'broken')).exists());
		}
	});
	expect(guilty).toMatchObject({ sha: shas[11], pr: 111, subject: 'Change 11 (#111)' });
	expect(checked.length).toBeLessThanOrEqual(6);
	rmSync(dir, { recursive: true, force: true });
});

test('a red commit that passes again is flaky: nobody is guilty', async () => {
	const { findGuilty } = await import('../scripts/bisect');
	const { dir, shas } = repo(4, null);
	const guilty = await findGuilty({ dir, good: shas[0], bad: shas[4], check: async () => true });
	expect(guilty).toBeNull();
	rmSync(dir, { recursive: true, force: true });
});

test('without a known green commit only the red commit itself is blamed', async () => {
	const { findGuilty } = await import('../scripts/bisect');
	const { dir, shas } = repo(3, 3);
	const guilty = await findGuilty({
		dir,
		good: null,
		bad: shas[3],
		check: async (sha) => sha !== shas[3]
	});
	expect(guilty).toMatchObject({ sha: shas[3], pr: 103 });
	rmSync(dir, { recursive: true, force: true });
});
