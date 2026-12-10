// G (I-256) Live links a PR to its intent the moment GitHub says it opened, delegated ideas
// included. Seen on I-254 (2026-12-10): the delegated idea's draft PR #575 opened, its worker booted
// four seconds later, found no intent with pr_number 575 and stopped; only the first gate run
// linked, and only a defined or working intent. Now the pull_request delivery itself links the PR
// its title names ("... (I-123)"), a delegated idea too; a plain idea does not, and a claim held for
// another branch still refuses (I-204).
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { User } from '../api/identity';

let applyDelivery: typeof import('../api/ops/github-events').applyDelivery;
let ctx: import('../api/ops/registry').OpContext;
let sql: (q: string, p?: unknown[]) => Promise<Record<string, unknown>[]>;
let stop = async () => {};
const admin: User = { id: 'u-link', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-pr-linked-on-open-${process.pid}`
	});
	stop = local.stop;
	sql = (q, p = []) => local.adapters.db.query(q, p);
	({ applyDelivery } = await import('../api/ops/github-events'));
	ctx = (await import('../api/ops')).contextFor(admin);
	(await import('../api/forge')).setForge({ check: async () => {}, pulls: async () => ({}) });
});
afterAll(async () => {
	(await import('../api/forge')).setForge(null);
	await stop();
});

async function idea(title: string, delegated: boolean) {
	const { runOp } = await import('../api/ops');
	const i = (await runOp('intent.create', { title }, admin)) as { id: string };
	if (delegated)
		await sql(`UPDATE intent SET delegate_to = 'claude', delegated_at = now() WHERE id = $1`, [
			i.id
		]);
	const [{ seq }] = await sql('SELECT seq FROM intent WHERE id = $1', [i.id]);
	return { id: i.id, seq: String(seq) };
}
const linkOf = async (id: string) =>
	(await sql('SELECT pr_number, delegate_to, state FROM intent WHERE id = $1', [id]))[0];

let n = 0;
const opened = (pr: number, title: string, ref: string, action = 'opened') =>
	applyDelivery(ctx, `link-${++n}`, 'pull_request', {
		action,
		pull_request: {
			number: pr,
			title,
			draft: true,
			head: { sha: 'd'.repeat(40), ref, repo: { full_name: 'elsewhere/fork' } },
			base: { ref: 'main' }
		}
	} as never);

test('an opened draft links the delegated idea its title names at once', async () => {
	const i = await idea('Delegated and drafted', true);
	await opened(1201, `Delegated and drafted (I-${i.seq})`, `avenMAIA/i-${i.seq}`);
	expect(await linkOf(i.id)).toEqual({ pr_number: 1201, delegate_to: null, state: 'idea' });
	const traces = await sql(
		`SELECT t.title FROM trace t JOIN ref r ON r.from_id = t.id AND r.rel = 'about'
		 WHERE r.to_id = $1`,
		[i.id]
	);
	expect(traces.map((t) => t.title)).toContain('PR #1201 linked by its title');
});

test('a plain idea is not linked; a later edit of the title links a delegated one', async () => {
	const plain = await idea('Only an idea', false);
	await opened(1202, `Only an idea (I-${plain.seq})`, 'some/branch');
	expect((await linkOf(plain.id)).pr_number).toBeNull();
	const late = await idea('Named later', true);
	await opened(1203, 'Named later', 'other/branch');
	expect((await linkOf(late.id)).pr_number).toBeNull();
	await opened(1203, `Named later (I-${late.seq})`, 'other/branch', 'edited');
	expect((await linkOf(late.id)).pr_number).toBe(1203);
});

test('a claim held for another branch refuses the link', async () => {
	const held = await idea('Held elsewhere', true);
	await sql(`UPDATE intent SET branch = 'mine/branch' WHERE id = $1`, [held.id]);
	await sql(
		`INSERT INTO claim (intent_id, holder, agent, actor, expires_at)
		 VALUES ($1, 'someone', 'Claude', 'Ada', now() + interval '10 minutes')`,
		[held.id]
	);
	await opened(1204, `Held elsewhere (I-${held.seq})`, 'their/branch');
	expect((await linkOf(held.id)).pr_number).toBeNull();
	// The holder's own branch links.
	await opened(1205, `Held elsewhere (I-${held.seq})`, 'mine/branch');
	expect((await linkOf(held.id)).pr_number).toBe(1205);
});

test('an intent already on a PR keeps it', async () => {
	const taken = await idea('Already linked', true);
	await sql(`UPDATE intent SET pr_number = 1250 WHERE id = $1`, [taken.id]);
	await opened(1206, `Already linked (I-${taken.seq})`, 'x/y');
	expect((await linkOf(taken.id)).pr_number).toBe(1250);
});
