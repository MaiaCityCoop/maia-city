// G (I-239) A gate's verdict is reused wherever its inputs are unchanged. 2026-12-03..10: 70,015
// gate verdicts on PRs (about 300 per merge), 0.8% failed: almost all PR gate work confirmed what
// was known. A verdict is derived data of (def_hash, input hash): main's runner traces each gate on
// a push and reports what the run opened (its manifest); the judge hashes that manifest against a
// commit's git tree, asked of GitHub, never of the run. A gate whose read files are unchanged on
// another commit reuses the verdict; changing one file it read reruns exactly the gates that read
// it; a manifest a PR's own run reports is never kept; a closure that cannot be known runs.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';
import { activeGate, asUser } from '../test/helpers/active-gate';

let run: (name: string, input?: object) => Promise<any>;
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
		filesDir: `/tmp/maia-gate-inputs-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, asUser(person));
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
/** A commit with these files (path -> content id); directories follow from the paths. */
function commit(files: Record<string, string>) {
	const sha = (++n).toString(16).padStart(40, '0');
	const dirs = new Set<string>();
	for (const p of Object.keys(files)) {
		const parts = p.split('/');
		for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
	}
	const tree: Tree = [
		...[...dirs].map((path) => ({ path, type: 'tree' as const, mode: '040000', sha: `t-${path}` })),
		...Object.entries(files).map(([path, id]) => ({
			path,
			type: 'blob' as const,
			mode: '100644',
			sha: id.padEnd(40, '0')
		}))
	];
	commits.set(sha, { tree: `tree${n}`.padEnd(40, '0'), parents: [], files: tree });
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
const pr = (sha: string, number = 41): CiClaims => ({
	sha,
	ref: `refs/pull/${number}/merge`,
	pr: number,
	event: 'pull_request',
	runId: `r${sha}`
});

async function gate(title: string) {
	return (await activeGate(person, {
		title,
		runner: 'test',
		spec: { path: `gates/${title}.test.ts` },
		rule: '== 1',
		strength: 'tested',
		scope: 'global',
		source: { base64: Buffer.from(`// ${title}`).toString('base64') }
	})) as { id: string; def_hash: string };
}

const BASE = {
	'bun.lock': 'lock1',
	'package.json': 'pkg1',
	'api/a.ts': 'a1',
	'api/b.ts': 'b1',
	'src/c.ts': 'c1',
	'README.md': 'r1'
};
/** What gate alpha's run opened: api/a.ts, the api directory's listing, a probe for a missing file. */
const READS_A = ['f:package.json', 'f:api/a.ts', 'd:api', 'p:api/missing.ts'];
const READS_C = ['f:package.json', 'f:src/c.ts'];

const report = (
	claims: CiClaims,
	g: { id: string; def_hash: string },
	value: number,
	files?: string[]
) =>
	ci(
		'gate.report',
		{
			sandboxed: true,
			gate_id: g.id,
			def_hash: g.def_hash,
			value,
			...(files ? { inputs: { files } } : {})
		},
		claims
	);
const reuse = (claims: CiClaims) => ci('gate.reuse', {}, claims);
const missingOf = async (claims: CiClaims) => (await reuse(claims)).missing as string[];

let alpha: { id: string; def_hash: string; name: string };
let gamma: { id: string; def_hash: string; name: string };

test("main records what each gate read; a PR whose read files are unchanged reuses main's verdict", async () => {
	const a = await gate('inputs-alpha');
	const c = await gate('inputs-gamma');
	const names = await run('gate.list', { limit: 500 });
	const nameOf = (id: string) =>
		(names.gates ?? names).find((g: { id: string }) => g.id === id)?.name as string;
	alpha = { ...a, name: nameOf(a.id) };
	gamma = { ...c, name: nameOf(c.id) };
	const main = commit(BASE);
	await report(push(main), a, 1, READS_A);
	await report(push(main), c, 1, READS_C);
	// A PR that changes only README.md and src/c.ts: alpha read neither, gamma read src/c.ts.
	const head = commit({ ...BASE, 'README.md': 'r2', 'src/c.ts': 'c2' });
	const missing = await missingOf(pr(head));
	expect(missing).not.toContain(alpha.name);
	expect(missing).toContain(gamma.name);
	const f = await ci('gate.finish', { head_sha: head }, pr(head));
	expect(f.missing).not.toContain(alpha.name);
});

test('changing a file a gate read, its directory listing or a probed path reruns it', async () => {
	expect(await missingOf(pr(commit({ ...BASE, 'api/a.ts': 'a2' })))).toContain(alpha.name);
	// A new file in a directory alpha listed.
	expect(await missingOf(pr(commit({ ...BASE, 'api/new.ts': 'n1' })))).toContain(alpha.name);
	// The path alpha probed now exists.
	expect(await missingOf(pr(commit({ ...BASE, 'api/missing.ts': 'm1' })))).toContain(alpha.name);
	// Another lockfile means other installed packages.
	expect(await missingOf(pr(commit({ ...BASE, 'bun.lock': 'lock2' })))).toContain(alpha.name);
	// A file alpha never read changes nothing for it, and nothing it read changed for gamma either.
	const other = await missingOf(pr(commit({ ...BASE, 'README.md': 'r3' })));
	expect(other).not.toContain(alpha.name);
	expect(other).not.toContain(gamma.name);
});

test("a manifest from a PR's own run is never kept, so no other run reuses it", async () => {
	const d = await gate('inputs-delta');
	const first = commit({ ...BASE, 'src/d.ts': 'd1' });
	await report(pr(first, 42), d, 1, ['f:src/d.ts']);
	const second = commit({ ...BASE, 'src/d.ts': 'd1', 'README.md': 'r4' });
	const r = await reuse(push(second));
	expect(r.verdicts.map((v: { gate_id: string }) => v.gate_id)).not.toContain(d.id);
});

test('a failure stands: a failing newest verdict on the same inputs, or on this commit, is not reused', async () => {
	const e = await gate('inputs-epsilon');
	const one = commit({ ...BASE, 'src/e.ts': 'e1' });
	await report(push(one), e, 1, ['f:src/e.ts']);
	const two = commit({ ...BASE, 'src/e.ts': 'e1', 'README.md': 'r5' });
	await report(push(two), e, 0, ['f:src/e.ts']);
	const three = commit({ ...BASE, 'src/e.ts': 'e1', 'README.md': 'r6' });
	const r = await reuse(pr(three));
	expect(r.verdicts.map((v: { gate_id: string }) => v.gate_id)).not.toContain(e.id);
});

test('a closure git cannot vouch for is not kept: a read file git does not track', async () => {
	const z = await gate('inputs-zeta');
	const one = commit({ ...BASE, 'src/z.ts': 'z1' });
	await report(push(one), z, 1, ['f:src/z.ts', 'f:.svelte-kit/generated.ts']);
	const two = commit({ ...BASE, 'src/z.ts': 'z1', 'README.md': 'r7' });
	const r = await reuse(pr(two));
	expect(r.verdicts.map((v: { gate_id: string }) => v.gate_id)).not.toContain(z.id);
});

test('the runner turns a trace into a manifest, and refuses one it cannot know', async () => {
	const { parseTrace } = await import('../scripts/gate-inputs');
	const ws = '/w/s';
	const lines = [
		'openat(AT_FDCWD</w/s>, "/w/s/api/a.ts", O_RDONLY|O_CLOEXEC) = 3</w/s/api/a.ts>',
		'openat(AT_FDCWD</w/s>, "api", O_RDONLY|O_CLOEXEC|O_DIRECTORY) = 4</w/s/api>',
		'openat(4</w/s/api>, "b.ts", O_RDONLY) = 5</w/s/api/b.ts>',
		'openat(AT_FDCWD</w/s>, "/w/s/api/x.ts", O_RDONLY) = -1 ENOENT (No such file or directory)',
		'newfstatat(AT_FDCWD</w/s>, "/w/s/src", {st_mode=S_IFDIR|0755, st_size=4096, ...}, 0) = 0',
		'access("/w/s/src/c.ts", R_OK) = 0',
		'openat(AT_FDCWD</w/s>, "/w/s/node_modules/x/index.js", O_RDONLY) = 6</w/s/node_modules/x/index.js>',
		'openat(AT_FDCWD</w/s>, "/w/s/gates/me.test.ts", O_RDONLY) = 7</w/s/gates/me.test.ts>',
		'openat(AT_FDCWD</w/s>, "/etc/ld.so.cache", O_RDONLY) = 8</etc/ld.so.cache>',
		'+++ exited with 0 +++'
	];
	expect(parseTrace(lines, ws, 'gates/me.test.ts')).toEqual([
		'd:api',
		'f:api/a.ts',
		'f:api/b.ts',
		'p:api/x.ts',
		'p:src',
		'p:src/c.ts'
	]);
	const refused = [
		'chdir("/w/s/api") = 0',
		'io_uring_setup(8, {...}) = 9',
		'openat(AT_FDCWD</w/s>, "/w/s/.git/HEAD", O_RDONLY) = 3</w/s/.git/HEAD>',
		'openat(AT_FDCWD</w/s>, "/w/s/a\\"b", O_RDONLY) = 3</w/s/a"b>',
		'something we cannot read'
	];
	for (const bad of refused)
		expect(parseTrace([lines[0]!, bad], ws, 'gates/me.test.ts')).toBeNull();
});
