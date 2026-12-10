// G (I-295) The judge demands the gate version an intent proposes, even one proposed after its run.
// I-288's pipeline model found it: Push, Measure (check green), Define (a new version of the
// intent's own gate), Merge, and the new version merges unmeasured (#435, #486, #492). Two rules
// close it, and each alone is not enough: a version proposed or withdrawn on an intent posts its
// PR's check again (as a todo change does, I-166), and the open work counts an intent's gate green
// only by a verdict of the version the intent proposes, not of any version.
import { expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';
import { b64, claims as ciClaims, gateDef, recordingForge } from '../test/helpers/fixtures';
import { useLocal } from '../test/helpers/local';

const person: User = { id: 'u-ov', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
const { forge, posted } = recordingForge();
const { run, ci } = useLocal('gate-ownversion', { as: person, forge });

const pr = (n: number, sha: string): CiClaims =>
	ciClaims.pr(n, sha, { runId: `r${n}-${sha.slice(0, 4)}` });
const head = 'b'.repeat(40);

const version = (n: number, intent: string, text: string, id?: string) =>
	run('gate.define', {
		...(id ? { id } : {}),
		intent,
		...gateDef(`gates/own-${n}.test.ts`, { title: `own ${n}`, source: { base64: b64(text) } })
	}) as Promise<{ id: string; def_hash: string }>;

/** A working intent on PR n with one gate of its own and its one todo done. */
async function building(n: number) {
	const { id } = await run('intent.create', {
		title: `Own version ${n}`,
		research: 'Read.',
		goal: '## First principles\nOne version.'
	});
	const t = await run('todo.add', { intent: id, title: 'Build it' });
	const g = await version(n, id, `// own ${n} v1`);
	await run('intent.move', { intent: id, state: 'defined' });
	await run('intent.move', { intent: id, state: 'working' });
	await run('todo.update', { id: t.id, done: true });
	await run('intent.update', { intent: id, pr_number: n });
	const name = (await run('intent.get', { intent: id })).gates.find((x: any) => x.id === g.id).name;
	return { id: id as string, gate: g.id, name: name as string };
}

/** Reports every planned gate of the run as passing and finishes it. */
async function judge(claims: CiClaims) {
	const plan = (await ci('gate.plan', {}, claims)).gates as { gate_id: string; def_hash: string }[];
	for (const g of plan)
		await ci(
			'gate.report',
			{ sandboxed: true, gate_id: g.gate_id, def_hash: g.def_hash, value: 1 },
			claims
		);
	return ci('gate.finish', { head_sha: head }, claims);
}

test('a version proposed after a green run turns the check red, naming the gate', async () => {
	const w = await building(951);
	expect((await judge(pr(951, '9'.repeat(40)))).conclusion).toBe('success');
	const before = posted.length;
	await version(951, w.id, '// own 951 v2', w.gate);
	expect(posted.length).toBe(before + 1);
	const c = posted.at(-1)!;
	expect([c.sha, c.conclusion]).toEqual([head, 'failure']);
	expect(c.summary).toContain(`gate: ${w.name}`);
});

test('the open work asks for the proposed version, not any version measured on the commit', async () => {
	const w = await building(952);
	const claims = pr(952, '8'.repeat(40));
	expect((await judge(claims)).conclusion).toBe('success');
	await version(952, w.id, '// own 952 v2', w.gate);
	// The same run finished again (its pinned plan measured v1 only): v2 is still open.
	const again = await ci('gate.finish', { head_sha: head }, claims);
	expect(again.conclusion).toBe('failure');
	expect(again.open).toEqual([`gate: ${w.name}`]);
	await expect(run('intent.move', { intent: w.id, state: 'merged' })).rejects.toThrow(/open_work/);
	// A new run plans the proposed version, measures it and goes green.
	expect((await judge(pr(952, '7'.repeat(40)))).conclusion).toBe('success');
});

test('withdrawing a proposed version posts the check again', async () => {
	const w = await building(953);
	await version(953, w.id, '// own 953 v2', w.gate);
	expect((await judge(pr(953, '6'.repeat(40)))).conclusion).toBe('success');
	const before = posted.length;
	await run('gate.withdraw', { id: w.gate, intent: w.id });
	expect(posted.length).toBe(before + 1);
});
