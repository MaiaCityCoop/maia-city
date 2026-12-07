// The gate runner end to end, against a local API and locally signed OIDC tokens:
// plan, hash-locked sources written over the workspace, run, report, verdict, exit code.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import type { User } from '../api/identity';

let runOp: (name: string, input: unknown, user: User) => Promise<unknown>;
let stop = async () => {};
let api: ReturnType<typeof Bun.serve>;
let tokens: ReturnType<typeof Bun.serve>;
let runCiOp: (name: string, input: unknown, ci: unknown) => Promise<unknown>;
/** What the stand-in OIDC endpoint signs: a PR run unless a test says otherwise. */
let claims: Record<string, string> = {
	event_name: 'pull_request',
	ref: 'refs/pull/90/merge',
	sha: 'b'.repeat(40)
};
// A person: retiring gates and swapping their tests is a person's decision (I-53).
const admin: User = { id: 'u-admin', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-runner-${Date.now()}`
	});
	stop = local.stop;
	({ runOp, runCiOp } = await import('../api/ops'));
	// Test files share one process: no forge left over from another file.
	(await import('../api/forge')).setForge(null);
	const { CI_AUDIENCE, CI_ISSUER, CI_RUNNER_WORKFLOW, useCiKeys } = await import('../api/ci');
	const app = (await import('../api/index')).default;
	api = Bun.serve({ port: 0, fetch: (req) => app.fetch(req) });

	// Stands in for GitHub's OIDC endpoint: a PR run of the pinned runner.
	const { publicKey, privateKey } = await generateKeyPair('RS256');
	const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
	useCiKeys(createLocalJWKSet({ keys: [jwk] }));
	tokens = Bun.serve({
		port: 0,
		fetch: async () =>
			Response.json({
				value: await new SignJWT({
					repository: 'MaiaCityCoop/maia.city',
					job_workflow_ref: CI_RUNNER_WORKFLOW,
					...claims,
					// Each runner process is its own run: the judge pins a plan per run (I-76).
					run_id: String(++runs)
				})
					.setProtectedHeader({ alg: 'RS256', kid: 'k1' })
					.setIssuer(CI_ISSUER)
					.setAudience(CI_AUDIENCE)
					.setIssuedAt()
					.setExpirationTime('5m')
					.sign(privateKey)
			})
	});
});
afterAll(async () => {
	api?.stop(true);
	tokens?.stop(true);
	await stop();
});

let runs = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (name: string, input: object = {}) => runOp(name, input, admin) as any;
const b64 = (s: string) => ({ base64: Buffer.from(s).toString('base64') });

/** Async, so this process's API can answer the runner while it runs. */
async function runner(ws: string, env: Record<string, string> = {}) {
	const p = Bun.spawn(['bun', 'scripts/gate-runner.ts', ws], {
		stdout: 'pipe',
		stderr: 'pipe',
		env: {
			...process.env,
			MAIA_GATE_API: `http://localhost:${api.port}`,
			ACTIONS_ID_TOKEN_REQUEST_URL: `http://localhost:${tokens.port}/token?x=1`,
			ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-token',
			...env
		}
	});
	const [out, err, code] = await Promise.all([
		new Response(p.stdout).text(),
		new Response(p.stderr).text(),
		p.exited
	]);
	return { code, out: out + err };
}

test('the runner judges a PR with the locked sources, not the workspace copies', async () => {
	const intent = await run('intent.create', { title: 'Runner' });
	await run('intent.update', { intent: intent.id, pr_number: 90 });
	const t = await run('gate.define', {
		title: 'Truth holds',
		runner: 'test',
		spec: { path: 'gates/truth.test.ts' },
		rule: '== 1',
		strength: 'tested',
		scope: 'global',
		source: b64(`import { test, expect } from 'bun:test';\ntest('t', () => expect(1).toBe(1));\n`)
	});
	await run('gate.activate', { id: t.id, def_hash: t.def_hash });
	const m = await run('gate.define', {
		title: 'Small number',
		runner: 'metric',
		spec: { path: 'gates/size.ts' },
		rule: '<= 50',
		strength: 'measured',
		source: b64('console.log(42)\n')
	});
	await run('gate.activate', { id: m.id, def_hash: m.def_hash });
	await run('intent.require', { intent: intent.id, gate: m.id });

	// The PR tries to weaken both gates in its workspace: the runner must ignore that.
	const ws = mkdtempSync(join(tmpdir(), 'maia-ws-'));
	Bun.spawnSync(['mkdir', '-p', join(ws, 'gates')]);
	writeFileSync(join(ws, 'gates/size.ts'), 'console.log(1)\n');
	writeFileSync(join(ws, 'gates/truth.test.ts'), 'throw new Error("weakened")\n');

	const r = await runner(ws);
	expect(r.out).toContain('PASS  ');
	expect(r.out).toContain('Small number: 42 (<= 50)');
	expect(r.code).toBe(0);
	expect(readFileSync(join(ws, 'gates/size.ts'), 'utf8')).toBe('console.log(42)\n');

	const g = await run('gate.get', { id: m.id });
	expect([g.verdicts[0].value, g.verdicts[0].pass, g.verdicts[0].pr_number]).toEqual([
		42,
		true,
		90
	]);
	expect(g.verdicts[0].commit_sha).toBe('b'.repeat(40));

	// A stricter version that 42 does not meet: the runner exits 1.
	const strict = await run('gate.define', {
		id: m.id,
		title: 'Small number',
		runner: 'metric',
		spec: { path: 'gates/size.ts' },
		rule: '<= 40',
		strength: 'measured',
		source: b64('console.log(42)\n')
	});
	await run('gate.activate', { id: m.id, def_hash: strict.def_hash });
	const r2 = await runner(ws);
	expect(r2.out).toContain('FAIL  G-');
	expect(r2.code).toBe(1);
}, 60_000);

const git = (dir: string, ...args: string[]) =>
	Bun.spawnSync(['git', ...args], {
		cwd: dir,
		env: {
			PATH: process.env.PATH ?? '',
			HOME: dir,
			GIT_AUTHOR_NAME: 't',
			GIT_AUTHOR_EMAIL: 't@t',
			GIT_COMMITTER_NAME: 't',
			GIT_COMMITTER_EMAIL: 't@t'
		}
	})
		.stdout.toString()
		.trim();

test('a red main blames the PR that broke it and hands its intent back (I-10)', async () => {
	// Earlier tests' gates stay active; retire them so only this gate decides.
	for (const g of await run('gate.list')) await run('gate.retire', { id: g.id });
	const g = await run('gate.define', {
		title: 'Nothing broken',
		runner: 'metric',
		scope: 'global',
		spec: { path: 'gates/broken.ts' },
		rule: '== 0',
		strength: 'measured',
		source: b64(
			"import { existsSync } from 'node:fs';\nconsole.log(existsSync('broken') ? 1 : 0);\n"
		)
	});
	await run('gate.activate', { id: g.id, def_hash: g.def_hash });

	// main: a green start, then PRs #201..#204, where #202 breaks the gate.
	const ws = mkdtempSync(join(tmpdir(), 'maia-red-'));
	git(ws, 'init', '-q', '-b', 'main');
	const shas: string[] = [];
	for (let n = 200; n <= 204; n++) {
		writeFileSync(join(ws, 'n.txt'), String(n));
		if (n === 202) writeFileSync(join(ws, 'broken'), '');
		git(ws, 'add', '.');
		git(ws, 'commit', '-qm', n === 200 ? 'Start' : `Change ${n} (#${n})`);
		shas.push(git(ws, 'rev-parse', 'HEAD'));
	}
	const push = (sha: string) => ({
		sha,
		ref: 'refs/heads/main',
		pr: null,
		event: 'push',
		runId: 'r'
	});
	await runCiOp('gate.report', { gate_id: g.id, def_hash: g.def_hash, value: 0 }, push(shas[0]));

	// The intent of #202 landed and is delivered.
	const intent = await run('intent.create', {
		title: 'Breaks main',
		goal: '## First principles\ng',
		research: 'r'
	});
	await run('todo.add', { intent: intent.id, title: 't' });
	await run('intent.require', { intent: intent.id, gate: g.id });
	await run('intent.move', { intent: intent.id, state: 'working' });
	await run('intent.update', { intent: intent.id, pr_number: 202 });
	await runCiOp('state.merged', { pr: 202 }, push(shas[2]));

	claims = { event_name: 'push', ref: 'refs/heads/main', sha: shas[4] };
	const outputs = join(mkdtempSync(join(tmpdir(), 'maia-out-')), 'github_output');
	writeFileSync(outputs, '');
	const r = await runner(ws, {
		GITHUB_REF: 'refs/heads/main',
		GITHUB_SHA: shas[4],
		GITHUB_OUTPUT: outputs
	});
	expect(r.out).toContain(`Red on main: blamed ${shas[2].slice(0, 7)} "Change 202 (#202)"`);
	expect(r.code).toBe(1);
	const i = await run('intent.get', { intent: intent.id });
	// I-22: the blamed commit goes to the job outputs, for the revert job.
	const lines = readFileSync(outputs, 'utf8').split('\n');
	expect(lines).toContain(`guilty_sha=${shas[2]}`);
	expect(lines).toContain('guilty_subject=Change 202 (#202)');
	expect(lines).toContain('guilty_pr=202');
	expect(lines).toContain(`guilty_intent=${i.name}`);
	expect(lines.some((l) => /^guilty_gates=G-\d+$/.test(l))).toBe(true);
	expect(i.state).toBe('working');
	expect(i.trace.find((t: { kind: string }) => t.kind === 'blocked').summary).toContain(
		`git revert ${shas[2]}`
	);
	// The probes were not reported: main's only red verdict is the run's own.
	const v = (await run('gate.get', { id: g.id })).verdicts;
	expect(v.map((x: { commit_sha: string }) => x.commit_sha)).toEqual([shas[4], shas[0]]);
}, 60_000);
