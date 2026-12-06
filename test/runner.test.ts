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
const admin: User = { id: 'u-admin', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-runner-${Date.now()}`
	});
	stop = local.stop;
	({ runOp } = await import('../api/ops'));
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
					event_name: 'pull_request',
					ref: 'refs/pull/90/merge',
					sha: 'b'.repeat(40),
					run_id: '7'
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (name: string, input: object = {}) => runOp(name, input, admin) as any;
const b64 = (s: string) => ({ base64: Buffer.from(s).toString('base64') });

/** Async, so this process's API can answer the runner while it runs. */
async function runner(ws: string) {
	const p = Bun.spawn(['bun', 'scripts/gate-runner.ts', ws], {
		stdout: 'pipe',
		stderr: 'pipe',
		env: {
			...process.env,
			MAIA_GATE_API: `http://localhost:${api.port}`,
			ACTIONS_ID_TOKEN_REQUEST_URL: `http://localhost:${tokens.port}/token?x=1`,
			ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-token'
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
