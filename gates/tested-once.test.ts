// G (I-66) A tree is measured once, and only the judge says so. 2026-12-07: one change ran its
// gates five times on the same code (PR, merge queue, main, next, live), about 15 minutes. Now the
// runner asks gate.reuse, which takes no input: the judge looks in its own verdicts for a commit
// with the same git tree (asked of GitHub, never of the run) where every planned gate at its
// active version passed, judges those values again for this run, and only then is nothing
// measured. A new or changed gate, a failed verdict, another tree or a tighter baseline means
// measuring again, and a forged claim of 'already passed' is refused.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input?: object) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
const person = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
/** What GitHub knows: each commit's tree and parents. */
const commits = new Map<string, { tree: string; parents: string[] }>();

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-testedonce-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, person);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
	const { setForge } = await import('../api/forge');
	setForge({
		check: async () => {},
		pulls: async () => ({}),
		commit: async (sha: string) => {
			const c = commits.get(sha);
			if (!c) throw new Error('unknown commit');
			return c;
		}
	});
});
afterAll(() => stop());

let n = 0;
/** A commit GitHub knows, with a tree and parents. */
function commit(tree: string, parents: string[] = []) {
	const sha = (++n).toString(16).padStart(40, '0');
	commits.set(sha, { tree: tree.padEnd(40, '0'), parents });
	return sha;
}
const queue = (sha: string, pr: number): CiClaims => ({
	sha,
	ref: `refs/heads/gh-readonly-queue/main/pr-${pr}-${sha}`,
	pr,
	event: 'merge_group',
	runId: `q${sha}`
});
const push = (sha: string, branch: 'main' | 'next'): CiClaims => ({
	sha,
	ref: `refs/heads/${branch}`,
	pr: null,
	event: 'push',
	branch,
	runId: `p${branch}${sha}`
});

async function gate(title: string, rule = '== 1', runner = 'test') {
	const g = await run('gate.define', {
		title,
		runner,
		spec: { path: `gates/${title}.ts` },
		rule,
		strength: runner === 'test' ? 'tested' : 'measured',
		scope: 'global',
		source: { base64: Buffer.from(`// ${title}`).toString('base64') }
	});
	await run('gate.activate', { id: g.id, def_hash: g.def_hash });
	return g as { id: string; def_hash: string };
}
/** Reports every planned gate: tests 1, metrics `metric` (or the given value for one gate). */
async function measureAll(claims: CiClaims, values: Record<string, number> = {}, metric = 5) {
	const plan = (await ci('gate.plan', {}, claims)).gates as {
		gate_id: string;
		def_hash: string;
		rule: string;
	}[];
	for (const g of plan)
		await ci(
			'gate.report',
			{
				gate_id: g.gate_id,
				def_hash: g.def_hash,
				value: values[g.gate_id] ?? (g.rule.startsWith('==') ? 1 : metric)
			},
			claims
		);
	return plan;
}
const reuse = (claims: CiClaims) => ci('gate.reuse', {}, claims);

test('the merge queue measured this commit: main reuses it, and its check passes', async () => {
	await gate('alpha');
	await gate('beta');
	const m = commit('t1', [commit('t0')]);
	await measureAll(queue(m, 11));
	const r = await reuse(push(m, 'main'));
	expect(r.reused).toBe(true);
	expect(r.verdicts.every((v: { pass: boolean }) => v.pass)).toBe(true);
	const f = await ci('gate.finish', {}, push(m, 'main'));
	expect([f.conclusion, f.missing]).toEqual(['success', []]);
	// Asking again writes nothing new and still says reused.
	expect((await reuse(push(m, 'main'))).reused).toBe(true);
});

test('a promotion merge with the same tree on next reuses main', async () => {
	const m = commit('t2', [commit('t1')]);
	await measureAll(push(m, 'main'));
	const nx = commit('t2', [commit('told'), m]);
	expect((await reuse(push(nx, 'next'))).reused).toBe(true);
});

test('another tree is measured again', async () => {
	const m = commit('t3');
	await measureAll(push(m, 'main'));
	const nx = commit('t3other', [m]);
	const r = await reuse(push(nx, 'next'));
	expect(r.reused).toBe(false);
	expect((await ci('gate.finish', {}, push(nx, 'next'))).conclusion).toBe('failure');
});

test('a failed verdict on the same tree is not reused', async () => {
	const alpha = (await ci('gate.plan', {}, push(commit('x'), 'main'))).gates[0].gate_id;
	const m = commit('t4');
	await measureAll(push(m, 'main'), { [alpha]: 0 });
	const r = await reuse(push(commit('t4', [m]), 'next'));
	expect(r.reused).toBe(false);
	expect(r.missing).toContain('G-1');
});

test('a new gate means measuring again', async () => {
	const m = commit('t5');
	await measureAll(push(m, 'main'));
	await gate('gamma');
	const r = await reuse(push(commit('t5', [m]), 'next'));
	expect(r.reused).toBe(false);
	expect(r.missing.length).toBe(1);
});

test('a baseline tightened since: the old value no longer passes, so it is measured again', async () => {
	const g = await gate('size', '<= 10', 'metric');
	const old = commit('t6');
	await measureAll(push(old, 'next'), {}, 5);
	// main improves the metric to 3: the ratchet now asks for <= 3.
	await measureAll(push(commit('t7'), 'main'), { [g.id]: 3 });
	const r = await reuse(push(commit('t6', [old]), 'next'));
	expect(r.reused).toBe(false);
	expect(r.missing.length).toBe(1);
});

test('a forged or stale claim of already passed is refused', async () => {
	const m = commit('t8');
	await expect(ci('gate.reuse', { tree: 't8', passed: true }, push(m, 'main'))).rejects.toThrow(
		/bad_input/
	);
	await expect(ci('gate.reuse', { commit: m }, push(m, 'main'))).rejects.toThrow(/bad_input/);
	// Nothing measured anywhere for this tree: nothing to reuse.
	expect((await reuse(push(m, 'main'))).reused).toBe(false);
	// A commit GitHub does not know is never matched.
	expect((await reuse(push('f'.repeat(40), 'main'))).reused).toBe(false);
});
