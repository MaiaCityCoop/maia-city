// I-303: a red main blames a commit only when its bisect has a green boundary under today's
// limit. 2026-12-10 09:42: main's run at f209ed8 (I-259, #609) measured G-242 14 against 13.
// state.last_green answered b10b276 (I-263, merged after f209ed8, its run green so far), which
// is no ancestor, so findGuilty fell back to [f209ed8] and blamed it without one probe. Its
// parent measured 14 too, and b10b276 already passed: I-259 went back to a worker for nothing.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findGuilty } from '../scripts/bisect';

const dir = mkdtempSync(join(tmpdir(), 'maia-stale-blame-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function git(...args: string[]) {
	const p = Bun.spawnSync(['git', ...args], {
		cwd: dir,
		env: {
			...process.env,
			GIT_AUTHOR_NAME: 't',
			GIT_AUTHOR_EMAIL: 't@t',
			GIT_COMMITTER_NAME: 't',
			GIT_COMMITTER_EMAIL: 't@t'
		}
	});
	if (p.exitCode !== 0) throw new Error(p.stderr.toString());
	return p.stdout.toString().trim();
}

git('init', '-q', '-b', 'main');
/** main's first-parent history, one squashed PR per commit; value is the gate's measure there. */
const value = new Map<string, number>();
function land(pr: number, v: number) {
	writeFileSync(join(dir, 'f'), String(pr));
	git('add', 'f');
	git('commit', '-q', '-m', `PR ${pr} (#${pr})`);
	const sha = git('rev-parse', 'HEAD');
	value.set(sha, v);
	return sha;
}
const [a, b, c, d, e] = [land(1, 13), land(2, 14), land(3, 14), land(4, 14), land(5, 13)];

const probe = (limit: number) => {
	const asked: string[] = [];
	const check = async (sha: string) => {
		asked.push(sha);
		return value.get(sha)! <= limit;
	};
	return { asked, check };
};

test('a last green commit that landed after the red run blames nobody: main is green again', async () => {
	// I-259's case: red at d (14 <= 13), and e (merged after it) is green.
	const p = probe(13);
	expect(await findGuilty({ dir, good: e, bad: d, check: p.check })).toBeNull();
	expect(p.asked).toContain(e);
});

test('without a usable green commit, a red parent clears the red commit', async () => {
	const p = probe(13);
	expect(await findGuilty({ dir, good: null, bad: d, check: p.check })).toBeNull();
	expect(p.asked).toEqual([d, c]);
});

test('a green boundary that fails at the limit the run judged blames nobody in the range', async () => {
	// The limit tightened since a was green at 14 <= 14: the range did not turn it red.
	value.set(a, 14);
	const p = probe(13);
	expect(await findGuilty({ dir, good: a, bad: d, check: p.check })).toBeNull();
	value.set(a, 13);
});

test('a real regression is still found, between a green boundary and the red run', async () => {
	const p = probe(13);
	expect(await findGuilty({ dir, good: a, bad: d, check: p.check })).toMatchObject({
		sha: b,
		pr: 2
	});
});

test('without a usable green commit, a red commit whose parent is green is blamed', async () => {
	const p = probe(13);
	expect(await findGuilty({ dir, good: null, bad: b, check: p.check })).toMatchObject({
		sha: b,
		pr: 2
	});
});
