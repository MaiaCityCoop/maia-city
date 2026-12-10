// G (I-251) Live switches a PR's auto-merge on itself, on every push.
// v2 (I-379): this is main's file; the active version had diverged from it since #672.
// 2026-12-10: a workflow minted the App's token after every CI run only to switch auto-merge on,
// though live already hears every push through GitHub's webhook. Now:
//   - a ready PR into main from this repository gets auto-merge switched on by live, through the
//     outbox, when it opens, reopens, becomes ready and on every push (a push can switch it off);
//   - unsent switches for one PR merge into the newest head;
//   - drafts, other bases and forks are left alone;
//   - a PR GitHub calls already clean (or unstable, I-96) is merged at the head live saw, as a squash.
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import type { AutoMerge, Forge } from '../api/forge';
import type { User } from '../api/identity';
import type { OpContext } from '../api/ops/registry';

const admin: User = { id: 'u-merge', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
const REPO = 'MaiaCityCoop/maia.city';
let ctx: OpContext;
let sql: (q: string, p?: unknown[]) => Promise<any[]>;
let stop = async () => {};
let setForge: (f: Forge | null) => void = () => {};
let events: typeof import('../api/ops/github-events');

const switched: AutoMerge[] = [];
let refuse = false;
const forge: Forge = {
	check: async () => {},
	pulls: async () => ({}),
	autoMerge: async (pr) => {
		switched.push(pr);
		if (refuse) throw new Error('github /graphql: 403');
		return 'enabled';
	}
};
let delivery = 0;
const pr = (o: {
	action?: string;
	draft?: boolean;
	base?: string;
	repo?: string;
	head?: string;
}) => ({
	action: o.action ?? 'opened',
	pull_request: {
		number: 77,
		node_id: 'PR_node77',
		draft: o.draft ?? false,
		base: { ref: o.base ?? 'main' },
		head: {
			sha: o.head ?? 'a'.repeat(40),
			ref: 'avenMAIA/i-77',
			repo: { full_name: o.repo ?? REPO }
		}
	}
});
const deliver = (payload: object) =>
	events.applyDelivery(ctx, `d-${++delivery}`, 'pull_request', payload as never);

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-automerge-${process.pid}`
	});
	stop = local.stop;
	ctx = (await import('../api/ops')).contextFor(admin);
	sql = (q, p = []) => ctx.db.query(q, p);
	({ setForge } = await import('../api/forge'));
	events = await import('../api/ops/github-events');
});
afterEach(async () => {
	switched.length = 0;
	refuse = false;
	setForge(null);
	await sql('DELETE FROM forge_outbox');
});
afterAll(() => stop());

test('a ready PR into main from this repository is switched on when it opens and on every push', async () => {
	setForge(forge);
	await deliver(pr({ action: 'opened' }));
	await deliver(pr({ action: 'synchronize', head: 'b'.repeat(40) }));
	expect(switched).toEqual([
		{ number: 77, node: 'PR_node77', head: 'a'.repeat(40) },
		{ number: 77, node: 'PR_node77', head: 'b'.repeat(40) }
	]);
});

test('drafts, other bases, forks and other actions are left alone', async () => {
	setForge(forge);
	await deliver(pr({ draft: true }));
	await deliver(pr({ base: 'next' }));
	await deliver(pr({ repo: 'someone/fork' }));
	await deliver(pr({ action: 'labeled' }));
	expect(switched).toEqual([]);
	// Becoming ready is the moment a draft is switched on.
	await deliver(pr({ action: 'ready_for_review' }));
	expect(switched).toHaveLength(1);
});

test('unsent switches for one PR merge into the newest head', async () => {
	setForge(forge);
	refuse = true;
	await deliver(pr({ head: '1'.repeat(40) }));
	await deliver(pr({ action: 'synchronize', head: '2'.repeat(40) }));
	await deliver(pr({ action: 'synchronize', head: '3'.repeat(40) }));
	const rows = await sql(
		`SELECT body FROM forge_outbox WHERE sent_at IS NULL AND kind = 'automerge'`
	);
	expect(rows).toHaveLength(1);
	expect(rows[0].body.pr.head).toBe('3'.repeat(40));
	refuse = false;
	switched.length = 0;
	await sql('UPDATE forge_outbox SET not_before = now() WHERE sent_at IS NULL');
	const { drain } = await import('../api/ops/forge-outbox');
	await drain(ctx);
	expect(switched.map((s) => s.head)).toEqual(['3'.repeat(40)]);
});

test('a PR GitHub calls already clean is merged at the head live saw, as a squash', async () => {
	const { privateKey } = generateKeyPairSync('rsa', {
		modulusLength: 2048,
		privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
		publicKeyEncoding: { type: 'spki', format: 'pem' }
	});
	const env = { id: process.env.MAIA_BOT_APP_ID, key: process.env.MAIA_BOT_PRIVATE_KEY };
	process.env.MAIA_BOT_APP_ID = '1';
	process.env.MAIA_BOT_PRIVATE_KEY = privateKey;
	const calls: { url: string; method: string; body: string }[] = [];
	const real = globalThis.fetch;
	globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
		const u = String(url);
		calls.push({ url: u, method: init.method ?? 'GET', body: String(init.body ?? '') });
		const body = u.endsWith('/installation')
			? { id: 7 }
			: u.endsWith('/access_tokens')
				? { token: 't', expires_at: new Date(Date.now() + 3_600_000).toISOString() }
				: u.endsWith('/graphql')
					? { errors: [{ message: 'Pull request Pull request is in clean status' }] }
					: { merged: true };
		return new Response(JSON.stringify(body), { status: 200 });
	}) as typeof fetch;
	try {
		setForge(null);
		const { getForge } = await import('../api/forge');
		const app = getForge();
		expect(app?.autoMerge).toBeDefined();
		expect(await app!.autoMerge!({ number: 9, node: 'PR_9', head: 'c'.repeat(40) })).toBe('merged');
		const merge = calls.find((c) => c.url.endsWith('/pulls/9/merge'));
		expect(merge?.method).toBe('PUT');
		expect(JSON.parse(merge!.body)).toEqual({ merge_method: 'squash', sha: 'c'.repeat(40) });
		const graphql = calls.find((c) => c.url.endsWith('/graphql'));
		expect(graphql!.body).toContain('enablePullRequestAutoMerge');
		expect(graphql!.body).toContain('SQUASH');
	} finally {
		globalThis.fetch = real;
		setForge(null);
		if (env.id === undefined) delete process.env.MAIA_BOT_APP_ID;
		else process.env.MAIA_BOT_APP_ID = env.id;
		if (env.key === undefined) delete process.env.MAIA_BOT_PRIVATE_KEY;
		else process.env.MAIA_BOT_PRIVATE_KEY = env.key;
	}
});
