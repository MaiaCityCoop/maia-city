// G (I-302) Speed never trades against safety: a Security gate is never reused on a guess. Verdict
// reuse by inputs (I-239) saves most of a PR's gate work, but it rests on a manifest of what the
// gate's run read. Security gates cost little and guard the most, so they run on every PR in full:
// only a commit whose whole git tree is identical (I-66) may stand in for their run. Any other gate
// keeps I-239's reuse, so this costs only the Security gates' own seconds.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';
import { activeGate } from '../test/helpers/active-gate';

let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let stop = async () => {};
const person = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
type Tree = { path: string; type: 'blob' | 'tree' | 'commit'; mode: string; sha: string }[];
/** What GitHub knows: each commit's tree id, parents and files. */
const commits = new Map<string, { tree: string; parents: string[]; files: Tree }>();

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-security-reuse-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
	const { setForge } = await import('../api/forge');
	const known = (sha: string) => {
		const c = commits.get(sha);
		if (!c) throw new Error('unknown commit');
		return c;
	};
	setForge({
		check: async () => {},
		pulls: async () => ({}),
		commit: async (sha: string) => known(sha),
		tree: async (sha: string) => known(sha).files
	} as never);
});
afterAll(() => stop());

let n = 0;
/** A commit with these files (path -> content id); the same files give the same tree id. */
function commit(files: Record<string, string>, parents: string[] = []) {
	const sha = `5ec${(++n).toString(16)}`.padStart(40, '0');
	const tree: Tree = [
		{ path: 'api', type: 'tree', mode: '040000', sha: 't-api' },
		{ path: 'src', type: 'tree', mode: '040000', sha: 't-src' },
		...Object.entries(files).map(([path, id]) => ({
			path,
			type: 'blob' as const,
			mode: '100644',
			sha: id.padEnd(40, '0')
		}))
	];
	const id = JSON.stringify(Object.entries(files).sort());
	commits.set(sha, { tree: Bun.hash(id).toString(16).padEnd(40, '0'), parents, files: tree });
	return sha;
}
const push = (sha: string): CiClaims => ({
	sha,
	ref: 'refs/heads/main',
	pr: null,
	event: 'push',
	branch: 'main',
	runId: `p${sha}`
});
const pr = (sha: string, number = 51): CiClaims => ({
	sha,
	ref: `refs/pull/${number}/merge`,
	pr: number,
	event: 'pull_request',
	runId: `r${sha}`
});

async function gate(title: string, skill?: string) {
	return (await activeGate(person, {
		title,
		runner: 'test',
		spec: { path: `gates/${title}.test.ts` },
		rule: '== 1',
		strength: 'tested',
		scope: 'global',
		...(skill ? { skill } : {}),
		source: { base64: Buffer.from(`// ${title}`).toString('base64') }
	})) as { id: string; def_hash: string };
}

const BASE = { 'package.json': 'pkg1', 'api/a.ts': 'a1', 'src/c.ts': 'c1', 'README.md': 'r1' };
const READS = ['f:package.json', 'f:api/a.ts'];
const report = (claims: CiClaims, g: { id: string; def_hash: string }, value: number) =>
	ci(
		'gate.report',
		{ sandboxed: true, gate_id: g.id, def_hash: g.def_hash, value, inputs: { files: READS } },
		claims
	);
const reusedIds = async (claims: CiClaims) =>
	((await ci('gate.reuse', {}, claims)).verdicts as { gate_id: string }[]).map((v) => v.gate_id);

let guard: { id: string; def_hash: string };
let plain: { id: string; def_hash: string };
let main: string;

test('a Security gate is measured again on a PR whose read files are unchanged; another gate is reused', async () => {
	guard = await gate('security-reuse-guard', 'Security');
	plain = await gate('security-reuse-plain', 'Coding');
	main = commit(BASE);
	await report(push(main), guard, 1);
	await report(push(main), plain, 1);
	// The PR changes only README.md: neither gate read it, yet only the plain gate may stand on that.
	const head = commit({ ...BASE, 'README.md': 'r2' });
	const reused = await reusedIds(pr(head));
	expect(reused).toContain(plain.id);
	expect(reused).not.toContain(guard.id);
	const missing = (await ci('gate.reuse', {}, pr(head))).missing as string[];
	expect(missing.length).toBeGreaterThan(0);
});

test('the same inputs on a push to main do not stand in for a Security gate either', async () => {
	const next = commit({ ...BASE, 'README.md': 'r3' }, [main]);
	const reused = await reusedIds(push(next));
	expect(reused).toContain(plain.id);
	expect(reused).not.toContain(guard.id);
});

test('an identical tree may stand in for a Security gate: an exact equality, not a guess', async () => {
	// A merge commit whose tree is main's own: nothing at all differs.
	const twin = commit(BASE, [main]);
	expect(commits.get(twin)!.tree).toBe(commits.get(main)!.tree);
	const reused = await reusedIds(pr(twin, 52));
	expect(reused).toContain(guard.id);
	expect(reused).toContain(plain.id);
});
