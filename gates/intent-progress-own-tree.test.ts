// G (I-226) A card's progress counts only verdicts from its own intent's tree and gate version.
// Samuel, 2026-12-09: I-220's card showed about a third while it shipped with every gate green;
// the bar took each gate's newest verdict from any PR, branch or version, and I-206's red PR #511
// was newest for G-86 and G-274. Before merge a gate counts by its newest verdict on the intent's
// own PR (on main while it has none); after merge by its newest verdict on main, next or live.
// Only the version the intent relies on counts: the one it proposes, else the active one.
// intent.progress and intent.get (the detail circle) answer the same.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { User } from '../api/identity';
import { activeGate } from '../test/helpers/active-gate';

type Counts = { gates: number; green: number; todos: number; done: number };
type Detail = { gates: { required: boolean; pass: boolean | null }[] };
let run: (name: string, input?: object) => Promise<unknown>;
let sql: (text: string, params?: unknown[]) => Promise<unknown[]>;
let stop = async () => {};
const admin: User = {
	id: 'u-own-tree',
	name: 'Ada',
	role: 'admin',
	liveRole: 'admin',
	agent: false
};

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-gate-own-tree-${process.pid}`
	});
	stop = local.stop;
	const ops = await import('../api/ops');
	run = (name, input = {}) => ops.runOp(name, input, admin);
	const { getAdapters } = await import('../api/adapters');
	const { db } = getAdapters();
	sql = (text, params = []) => db.query(text, params);
});
afterAll(() => stop());

let clock = Date.parse('2026-12-09T12:00:00Z');
/** A verdict, each newer than the last. */
async function verdict(
	gate: { id: string; def_hash: string },
	pass: boolean,
	ref: string,
	pr: number | null
) {
	clock += 60_000;
	await sql(
		`INSERT INTO verdict (id, gate_id, def_hash, commit_sha, value, pass, judge, ref, pr_number, at)
		 VALUES (gen_random_uuid(), $1, $2, 'fixture', $3, $4, 'fixture', $5, $6, $7)`,
		[gate.id, gate.def_hash, pass ? 1 : 0, pass, ref, pr, new Date(clock).toISOString()]
	);
}
const prRef = (pr: number) => `refs/pull/${pr}/merge`;

async function gate(title: string) {
	return activeGate(admin, {
		title,
		runner: 'test',
		spec: { path: `gates/${title}.test.ts` },
		rule: '== 1',
		strength: 'tested',
		source: { base64: Buffer.from(`// ${title}`).toString('base64') }
	});
}
async function intent(title: string, pr: number | null, g: { id: string }) {
	const { id } = (await run('intent.create', { title })) as { id: string };
	if (pr != null) await run('intent.update', { intent: id, pr_number: pr });
	await run('intent.require', { intent: id, gate: g.id });
	return id;
}
/** Green gates of an intent, by intent.progress, checked against intent.get. */
async function green(id: string) {
	const all = (await run('intent.progress')) as Record<string, Counts>;
	const detail = (await run('intent.get', { intent: id })) as Detail;
	const own = detail.gates.filter((x) => x.required);
	expect(own.filter((x) => x.pass === true).length).toBe(all[id]!.green);
	return all[id]!.green;
}

test("another intent's red PR does not turn this intent's gate red", async () => {
	const g = await gate('own-tree-pr');
	const a = await intent('Own tree A', 9101, g);
	await verdict(g, true, prRef(9101), 9101);
	await verdict(g, false, prRef(9102), 9102);
	expect(await green(a)).toBe(1);
	await verdict(g, false, prRef(9101), 9101);
	expect(await green(a)).toBe(0);
});

test('a passing verdict elsewhere does not turn this intent green before its own PR is', async () => {
	const g = await gate('own-tree-elsewhere');
	const a = await intent('Own tree B', 9201, g);
	await verdict(g, true, 'refs/heads/main', null);
	await verdict(g, true, prRef(9202), 9202);
	expect(await green(a)).toBe(0);
});

test('an intent without a PR counts by main', async () => {
	const g = await gate('own-tree-main');
	const a = await intent('Own tree C', null, g);
	await verdict(g, true, 'refs/heads/main', null);
	await verdict(g, false, prRef(9301), 9301);
	expect(await green(a)).toBe(1);
});

test('a merged intent counts by main, next and live, not by PRs', async () => {
	const g = await gate('own-tree-merged');
	const a = await intent('Own tree D', 9401, g);
	await sql(`UPDATE intent SET state = 'shipping' WHERE id = $1`, [a]);
	await verdict(g, true, 'refs/heads/next', null);
	await verdict(g, false, prRef(9402), 9402);
	expect(await green(a)).toBe(1);
	await verdict(g, false, 'refs/heads/main', null);
	expect(await green(a)).toBe(0);
});

test('only the gate version the intent relies on counts', async () => {
	const g = await gate('own-tree-version');
	const proposed = { id: g.id, def_hash: 'a'.repeat(64) };
	const mine = await intent('Own tree E', 9501, g);
	await sql(
		`INSERT INTO gate_change (intent_id, gate_id, def_hash, proposed_by) VALUES ($1, $2, $3, 'fixture')`,
		[mine, g.id, proposed.def_hash]
	);
	const other = await intent('Own tree F', 9502, g);
	// The active version passes on E's PR: E proposes another one, so it is not yet green.
	await verdict(g, true, prRef(9501), 9501);
	expect(await green(mine)).toBe(0);
	await verdict(proposed, true, prRef(9501), 9501);
	expect(await green(mine)).toBe(1);
	// F relies on the active version: E's proposed version on F's tree would not count.
	await verdict(proposed, true, prRef(9502), 9502);
	expect(await green(other)).toBe(0);
	await verdict(g, true, prRef(9502), 9502);
	expect(await green(other)).toBe(1);
});
