// G (I-400) Release and provenance checks fail closed. scripts/check-release.ts guards live's deploy
// (I-11) and scripts/provenance.ts checks what an environment serves (I-219). Both once had
// 'bootstrap' branches and treated a missing /health or bundle as a warning that exits 0, so live
// could deploy without a signed release or attested provenance being shown. Here each script runs
// against a fake /release, a fake /health and a fake forge (a `gh` on PATH) with each piece of
// evidence missing in turn: every case must exit non-zero and name what is missing; only the case
// with all the evidence exits 0.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const CHECK_RELEASE = join(ROOT, 'scripts/check-release.ts');
const PROVENANCE = join(ROOT, 'scripts/provenance.ts');
const COMMIT = 'c'.repeat(40);
const BUNDLE = 'b'.repeat(64);
const WORKFLOW = '.github/workflows/deploy.yml';

let dir = '';
let server: ReturnType<typeof Bun.serve>;
/** What the fake API answers, per path; a missing path is a 404. */
let routes: Record<string, unknown> = {};
let signedSha = '';

beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), 'fail-closed-'));
	server = Bun.serve({
		port: 0,
		hostname: '127.0.0.1',
		fetch(req) {
			const path = new URL(req.url).pathname;
			if (path.startsWith('/release/')) {
				const sha = path.slice('/release/'.length);
				return Response.json(
					sha === signedSha ? { signed: true, signed_by: 'Ada', name: 'R-1' } : { signed: false }
				);
			}
			if (path in routes) {
				const body = routes[path];
				return typeof body === 'string' ? new Response(body) : Response.json(body);
			}
			return new Response('not found', { status: 404 });
		}
	});
});

afterAll(() => {
	server?.stop(true);
	if (dir) rmSync(dir, { recursive: true, force: true });
});

const api = () => `http://127.0.0.1:${server.port}`;

// Async: the fake API answers from this process, so a blocking spawn would starve it.
async function run(script: string, args: string[], cwd: string, env: Record<string, string>) {
	const p = Bun.spawn(['bun', script, ...args], {
		cwd,
		env: {
			...process.env,
			NO_PROXY: '127.0.0.1,localhost',
			no_proxy: '127.0.0.1,localhost',
			...env
		},
		stdout: 'pipe',
		stderr: 'pipe'
	});
	const [out, err, code] = await Promise.all([
		new Response(p.stdout).text(),
		new Response(p.stderr).text(),
		p.exited
	]);
	return { code, out: out + err };
}

/** A repository whose HEAD is a merge of next into live, as the deploy job sees it. */
function repo(name: string, liveHasCheck: boolean) {
	const r = join(dir, name);
	mkdirSync(r, { recursive: true });
	const git = (...a: string[]) => {
		const p = Bun.spawnSync(['git', ...a], {
			cwd: r,
			env: {
				...process.env,
				GIT_AUTHOR_NAME: 't',
				GIT_AUTHOR_EMAIL: 't@t',
				GIT_COMMITTER_NAME: 't',
				GIT_COMMITTER_EMAIL: 't@t'
			}
		});
		if (p.exitCode !== 0) throw new Error(`git ${a.join(' ')}: ${p.stderr}`);
		return p.stdout.toString().trim();
	};
	git('init', '-q', '-b', 'live');
	mkdirSync(join(r, 'scripts'), { recursive: true });
	writeFileSync(join(r, 'a.txt'), 'live\n');
	if (liveHasCheck) writeFileSync(join(r, 'scripts/check-release.ts'), '// check\n');
	git('add', '-A');
	git('commit', '-q', '-m', 'live');
	git('checkout', '-q', '-b', 'next');
	writeFileSync(join(r, 'b.txt'), 'next\n');
	writeFileSync(join(r, 'scripts/check-release.ts'), '// check\n');
	git('add', '-A');
	git('commit', '-q', '-m', 'next');
	const next = git('rev-parse', 'HEAD');
	git('checkout', '-q', 'live');
	git('merge', '-q', '--no-ff', '-m', 'merge next', 'next');
	return { path: r, next };
}

test('check-release: a covered commit passes (the control)', async () => {
	const r = repo('signed', true);
	signedSha = r.next;
	const res = await run(CHECK_RELEASE, [], r.path, { LIVE_API_URL: api() });
	signedSha = '';
	expect(res.out).toContain('signed by Ada');
	expect(res.code).toBe(0);
});

test('check-release: no signed release is exit 1', async () => {
	const r = repo('unsigned', true);
	const res = await run(CHECK_RELEASE, [], r.path, { LIVE_API_URL: api() });
	expect(res.code).toBe(1);
	expect(res.out).toMatch(/No signed release/);
});

test('check-release: no bootstrap pass when live had no check before', async () => {
	const r = repo('first-rollout', false);
	const res = await run(CHECK_RELEASE, [], r.path, { LIVE_API_URL: api() });
	expect(res.code).toBe(1);
	expect(res.out).toMatch(/No signed release/);
});

test('check-release: an API that does not answer is exit 1, named', async () => {
	const r = repo('unreachable', true);
	const res = await run(CHECK_RELEASE, [], r.path, { LIVE_API_URL: 'http://127.0.0.1:9' });
	expect(res.code).toBe(1);
	expect(res.out).toMatch(/did not answer/);
});

test('check-release: outside a repository (no commit to check) is exit 1, named', async () => {
	const bare = join(dir, 'no-repo');
	mkdirSync(bare, { recursive: true });
	const res = await run(CHECK_RELEASE, [], bare, {
		LIVE_API_URL: api(),
		GIT_CEILING_DIRECTORIES: dir
	});
	expect(res.code).toBe(1);
	expect(res.out).toMatch(/no commit/i);
});

/** A fake forge: a `gh` on PATH that answers the attestations of one digest, or a 404. */
function forge(name: string, attestationFor: string | null) {
	const bin = join(dir, `gh-${name}`);
	mkdirSync(bin, { recursive: true });
	const statement = {
		subject: [{ name: 'api.zip', digest: { sha256: BUNDLE } }],
		predicate: {
			buildDefinition: {
				externalParameters: {
					workflow: {
						ref: 'refs/heads/live',
						repository: 'https://github.com/MaiaCityCoop/maia.city',
						path: WORKFLOW
					}
				},
				resolvedDependencies: [{ uri: 'git+https://github.com', digest: { gitCommit: COMMIT } }]
			}
		}
	};
	const body = JSON.stringify({
		attestations: [
			{
				bundle: {
					dsseEnvelope: { payload: Buffer.from(JSON.stringify(statement)).toString('base64') }
				}
			}
		]
	});
	writeFileSync(join(bin, 'body.json'), body);
	const script = attestationFor
		? `#!/bin/sh\ncase "$2" in *sha256:${attestationFor}) cat "${join(bin, 'body.json')}";; *) echo 'HTTP 404' >&2; exit 1;; esac\n`
		: `#!/bin/sh\necho 'HTTP 404' >&2\nexit 1\n`;
	writeFileSync(join(bin, 'gh'), script);
	chmodSync(join(bin, 'gh'), 0o755);
	return { PATH: `${bin}:${process.env.PATH}`, PROVENANCE_API_URL: api() };
}

test('provenance: an attested bundle passes (the control)', async () => {
	routes = { '/health': { commit: COMMIT, bundle: BUNDLE } };
	const res = await run(PROVENANCE, ['live'], ROOT, forge('ok', BUNDLE));
	expect(res.out).toContain(`attested by ${WORKFLOW}`);
	expect(res.code).toBe(0);
});

test('provenance: no /health is exit 1, named', async () => {
	routes = {};
	const res = await run(PROVENANCE, ['live'], ROOT, forge('no-health', BUNDLE));
	expect(res.code).toBe(1);
	expect(res.out).toMatch(/\/health/);
});

test('provenance: a garbled /health is exit 1', async () => {
	routes = { '/health': 'not json' };
	const res = await run(PROVENANCE, ['live'], ROOT, forge('garbled', BUNDLE));
	expect(res.code).toBe(1);
	expect(res.out).toMatch(/\/health/);
});

test('provenance: no bundle field (no bootstrap pass) is exit 1, named', async () => {
	routes = { '/health': { commit: COMMIT } };
	const res = await run(PROVENANCE, ['live'], ROOT, forge('no-bundle-field', BUNDLE));
	expect(res.code).toBe(1);
	expect(res.out).toMatch(/bundle/);
});

test('provenance: an empty bundle is exit 1, named', async () => {
	routes = { '/health': { commit: COMMIT, bundle: null } };
	const res = await run(PROVENANCE, ['live'], ROOT, forge('null-bundle', BUNDLE));
	expect(res.code).toBe(1);
	expect(res.out).toMatch(/bundle/);
});

test('provenance: no attestation (signature) is exit 1, named', async () => {
	routes = { '/health': { commit: COMMIT, bundle: BUNDLE } };
	const res = await run(PROVENANCE, ['live'], ROOT, forge('none', null));
	expect(res.code).toBe(1);
	expect(res.out).toMatch(/no attestation/);
});

test('provenance: an unknown environment is exit 1', async () => {
	routes = { '/health': { commit: COMMIT, bundle: BUNDLE } };
	const res = await run(PROVENANCE, ['staging'], ROOT, forge('env', BUNDLE));
	expect(res.code).toBe(1);
});
