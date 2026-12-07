// G (I-75) Resource counts tell the truth. 2026-12-07 the dashboard said 5830 files stored: every
// blob was counted, and they were gate run logs and gate sources; resource files were 0. Its 55
// links and 21 'commits, PRs, paths' disagreed with the Resources page (67 links, 0). Now the
// dashboard counts resources by what they point at (a stored file, a link, an intent) with the one
// rule the Resources page groups by, and there is no commit/PR/path group since I-50. The judge
// keeps a run log only for a failing verdict (Samuel, 2026-12-07); the gate page opens it.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let run: (name: string, input?: object) => Promise<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ci: (name: string, input: object) => Promise<any>;
let stop = async () => {};
const admin = { id: 'u-counts', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-counts-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, admin);
	const push = {
		sha: 'b'.repeat(40),
		ref: 'refs/heads/main',
		pr: null,
		event: 'push' as const,
		branch: 'main' as const,
		runId: 'r1'
	};
	ci = (name, input) => ops.runCiOp(name, input, push);
});
afterAll(() => stop());

const b64 = (s: string) => Buffer.from(s).toString('base64');

test('stored blobs that are no resource are not counted; links and intents match the page', async () => {
	// Leftovers: a gate source and a blob nobody made a resource of (like a run log).
	await run('gate.define', {
		title: 'counts leftover',
		runner: 'test',
		spec: { path: 'gates/leftover.test.ts' },
		rule: '== 1',
		strength: 'tested',
		source: { base64: b64('// a gate source') }
	});
	await run('blob.put', { base64: b64('a run log'), contentType: 'text/plain' });

	const { id: intent } = await run('intent.create', { title: 'Counts' });
	const { id: other } = await run('intent.create', { title: 'Other' });
	const { hash } = await run('blob.put', { base64: b64('# notes'), contentType: 'text/markdown' });
	await run('resource.add', { intent, kind: 'file', title: 'notes.md', blob_hash: hash });
	await run('resource.add', {
		intent,
		kind: 'article',
		title: 'An article',
		url: 'https://example.com/a'
	});
	// A PR is a link like any other.
	await run('resource.add', {
		intent,
		kind: 'other',
		title: 'PR 12',
		url: 'https://github.com/MaiaCityCoop/maia.city/pull/12'
	});
	await run('resource.add', { intent, kind: 'intent', title: 'Other', target_id: other });

	const summary = await run('dashboard.summary');
	expect(summary.resources).toEqual({ file: 1, link: 2, intent: 1 });
	expect(summary.blobs).toBeUndefined();

	// The same rule as the Resources page.
	const { resourceGroup } = await import('../src/lib/resource-group');
	const page: Record<string, number> = {};
	for (const r of await run('resource.library'))
		page[resourceGroup(r)] = (page[resourceGroup(r)] ?? 0) + 1;
	expect(page).toEqual(summary.resources);
});

test('no commits, PRs, paths group is left on the dashboard or the Resources page', () => {
	const read = (f: string) => readFileSync(new URL(`../src/lib/${f}`, import.meta.url), 'utf8');
	const dashboard = read('Dashboard.svelte');
	expect(dashboard).not.toMatch(/commits, PRs, paths/i);
	expect(dashboard).not.toMatch(/\.blobs\b/);
	expect(read('ResourceLibrary.svelte')).not.toMatch(/commits, PRs, paths/i);
	expect(read('resource-group.ts')).not.toMatch(/'git'/);
});

test('the judge keeps a log only for a failing verdict, and the gate page opens it', async () => {
	const g = await run('gate.define', {
		title: 'counts logs',
		runner: 'test',
		spec: { path: 'gates/logs.test.ts' },
		rule: '== 1',
		strength: 'tested',
		source: { base64: b64('// logs gate') }
	});
	await run('gate.activate', { id: g.id, def_hash: g.def_hash });
	const report = (value: number, log: string) =>
		ci('gate.report', { gate_id: g.id, def_hash: g.def_hash, value, log });
	await report(1, 'all 3 tests passed');
	await report(0, 'expected 1, got 0');
	const { verdicts } = await run('gate.get', { id: g.id });
	const failed = verdicts.find((v: { pass: boolean }) => !v.pass);
	const passed = verdicts.find((v: { pass: boolean }) => v.pass);
	expect(passed.log_hash).toBeNull();
	// The passing run's log was never stored.
	const { blake3 } = await import('@noble/hashes/blake3.js');
	const { bytesToHex } = await import('@noble/hashes/utils.js');
	const passHash = bytesToHex(blake3(new TextEncoder().encode('all 3 tests passed')));
	await expect(run('blob.text', { hash: passHash })).rejects.toThrow(/not_found/);
	expect((await run('blob.text', { hash: failed.log_hash })).text).toBe('expected 1, got 0');
	const view = readFileSync(new URL('../src/lib/GateView.svelte', import.meta.url), 'utf8');
	expect(view).toMatch(/log_hash/);
	expect(view).toMatch(/blob\.text/);
});
