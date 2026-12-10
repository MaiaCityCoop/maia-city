// G (I-302) Main and next measure everything. Speed work may let a PR's run measure less before the
// merge (verdict reuse, I-239), but never what main and next measure after it: every push to main
// and to next plans every active gate (the global ones and those of delivered intents), a PR plans
// nothing main would not, and every Security gate is in every plan. A gate that is active but has
// no verdict on either of main's last two judged commits is named in harness.metrics'
// quality.unmeasured_on_main and rises as a signal: active but unmeasured for more than one merge.
import { beforeAll, expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';
import { activeGate } from '../test/helpers/active-gate';
import { claims, gateDef } from '../test/helpers/fixtures';
import { useLocal } from '../test/helpers/local';

const person: User = { id: 'u-ada', name: 'Ada', role: 'admin', liveRole: 'admin', agent: false };
const { run, ci } = useLocal('gate-main-all', { as: person });

beforeAll(async () => {
	const { setForge } = await import('../api/forge');
	setForge(null);
});

let n = 0;
const sha = () => `a11${(++n).toString(16)}`.padStart(40, '0');
const push = (s: string, branch: 'main' | 'next'): CiClaims =>
	claims.main(s, { branch, runId: `p${s}` });
const pr = (s: string, number = 61): CiClaims => claims.pr(number, s, { runId: `r${s}` });

async function gate(title: string, skill?: string) {
	return (await activeGate(
		person,
		gateDef(`gates/${title}.test.ts`, {
			title,
			scope: 'global',
			...(skill ? { skill } : {})
		})
	)) as { id: string; def_hash: string };
}
const planIds = async (c: CiClaims) =>
	new Set(((await ci('gate.plan', {}, c)).gates as { gate_id: string }[]).map((g) => g.gate_id));

let a: { id: string; def_hash: string };
let b: { id: string; def_hash: string };

test('every push to main and to next plans every active gate; a PR plans nothing main would not', async () => {
	a = await gate('main-all-alpha', 'Security');
	b = await gate('main-all-beta', 'Coding');
	const active = ((await run('gate.list', { limit: 500 })) as any[])
		.filter(
			(g) => g.state === 'active' && g.scope === 'global' && ['test', 'metric'].includes(g.runner)
		)
		.map((g) => g.id as string);
	expect(active).toContain(a.id);
	const main = await planIds(push(sha(), 'main'));
	const next = await planIds(push(sha(), 'next'));
	const head = await planIds(pr(sha()));
	for (const id of active) {
		expect(main.has(id)).toBe(true);
		expect(next.has(id)).toBe(true);
	}
	for (const id of head) expect(main.has(id)).toBe(true);
	// A Security gate is in every plan, a PR's too.
	expect(head.has(a.id)).toBe(true);
});

const report = (c: CiClaims, g: { id: string; def_hash: string }) =>
	ci('gate.report', { sandboxed: true, gate_id: g.id, def_hash: g.def_hash, value: 1 }, c);
const quality = async () => (await run('harness.metrics')).quality;

test('a gate active but unmeasured on main for more than one merge is named and rises', async () => {
	const all = [...(await planIds(push(sha(), 'main')))];
	const others = ((await run('gate.list', { limit: 500 })) as any[]).filter(
		(g) => all.includes(g.id) && g.id !== b.id
	);
	// I-387: main's last two judged commits are ordered by verdict time, and PGlite's now() has
	// millisecond resolution. Merges come minutes apart; reported back to back here, two commits
	// could share a millisecond and tie, so the order of the last two was a coin toss. Each merge
	// starts on a later millisecond than the one before ended, as real merges do.
	const measure = async (s: string, skip: string[]) => {
		await Bun.sleep(2);
		for (const g of others) if (!skip.includes(g.id)) await report(push(s, 'main'), g);
		if (!skip.includes(b.id)) await report(push(s, 'main'), b);
	};
	await measure(sha(), []);
	// One merge without beta: still measured on one of main's last two commits.
	await measure(sha(), [b.id]);
	let q = await quality();
	expect(q.unmeasured_on_main).toEqual([]);
	// A second merge without it: an alarm.
	await measure(sha(), [b.id]);
	q = await quality();
	const name = ((await run('gate.list', { limit: 500 })) as any[]).find((g) => g.id === b.id).name;
	expect(q.unmeasured_on_main).toEqual([name]);
	expect(q.rising).toContain('unmeasured_on_main');
});
