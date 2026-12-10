// I-396: a Security gate guards the gates themselves, so a change to its source or rule is never
// only its intent's to make. release.pending names every Security gate whose definition changed in
// the release, for the signer (I-272), like a looser rule. And a new gate's ratchet slack is
// capped: an agent may not define one above TOLERANCE_CAP; only a person may.
import { afterAll, beforeAll, expect, test } from 'bun:test';

import type { CiClaims } from '../api/ci';
import type { User } from '../api/identity';
import { closeWork } from '../test/helpers/close-work';

let run: (name: string, input?: object, user?: User) => Promise<any>;
let ci: (name: string, input: object, claims: CiClaims) => Promise<any>;
let ops: any;
let stop = async () => {};
const agent: User = { id: 'u-sec-a', name: 'Ada', role: 'admin', liveRole: 'admin', agent: true };
const person: User = { id: 'u-sec-p', name: 'Pia', role: 'admin', liveRole: 'admin', agent: false };

beforeAll(async () => {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-sec-${process.pid}`
	});
	stop = local.stop;
	ops = await import('../api/ops');
	run = (name, input = {}, user = agent) => ops.runOp(name, input, user);
	ci = (name, input, claims) => ops.runCiOp(name, input, claims);
});
afterAll(() => stop());

const main = (sha: string): CiClaims => ({
	sha,
	ref: 'refs/heads/main',
	pr: null,
	event: 'push',
	branch: 'main',
	runId: `r-${sha.slice(0, 4)}`
});

const def = (path: string, source: string, more: object = {}) => ({
	title: 'Holds',
	runner: 'test',
	spec: { path },
	rule: '== 1',
	strength: 'tested',
	scope: 'global',
	source: { base64: Buffer.from(source).toString('base64') },
	...more
});

test('release.pending names every Security gate whose source or rule changed', async () => {
	const { activeGate } = await import('../test/helpers/active-gate');
	const sec = await activeGate(agent, def('gates/sec-a.test.ts', '// v1', { skill: 'Security' }));
	const secRule = await activeGate(
		agent,
		def('gates/sec-b.test.ts', '// v1', { skill: 'Security', rule: '<= 10' })
	);
	const plain = await activeGate(agent, def('gates/plain.test.ts', '// v1', { skill: 'Coding' }));

	const i = await run('intent.create', { title: 'Touches security gates', state: 'working' });
	const goal = '## Goal\n\nDo it.\n\n## First principles\n\nCuts. Unifies.\n\n## Touches\n\n- x';
	await run('intent.update', { intent: i.id, goal, pr_number: 9601 });
	// Same rule, weaker body: nothing about the rule says it loosens, the signer must still see it.
	await run(
		'gate.define',
		def('gates/sec-a.test.ts', '// v2 always passes', {
			id: sec.id,
			intent: i.id,
			skill: 'Security'
		})
	);
	await run(
		'gate.define',
		def('gates/sec-b.test.ts', '// v1', {
			id: secRule.id,
			intent: i.id,
			skill: 'Security',
			rule: '<= 5'
		})
	);
	await run(
		'gate.define',
		def('gates/plain.test.ts', '// v2', { id: plain.id, intent: i.id, skill: 'Coding' })
	);
	await run(
		'gate.define',
		def('gates/sec-new.test.ts', '// new', { intent: i.id, skill: 'Security' })
	);
	const sha = '9'.repeat(40);
	await ci('gate.apply', { pr: 9601 }, main(sha));
	await ci('state.merged', { pr: 9601, paths: ['gates/sec-a.test.ts'] }, main(sha));
	await closeWork(i.id);
	await run('intent.move', { intent: i.id, state: 'proposal' });

	const { openRelease } = await import('../api/ops/release');
	await openRelease(ops.contextFor(agent), '8'.repeat(40));
	const pending = await run('release.pending');
	const r = pending.intents.find((x: { id: string }) => x.id === i.id);
	const name = async (id: string) =>
		(await run('gate.library', { limit: 500 })).find((g: any) => g.id === id).name;
	const [a, b, p] = [await name(sec.id), await name(secRule.id), await name(plain.id)];
	const flagged = r.gates.filter((g: any) => g.security_changed).map((g: any) => g.name);
	expect(flagged.sort()).toEqual([a, b].sort());
	expect(r.gates.find((g: any) => g.name === p).security_changed).toBe(false);
	expect(pending.security_changes.sort()).toEqual([a, b].sort());
});

test('an agent may not define a new gate with slack above the cap; a person may', async () => {
	const { TOLERANCE_CAP } = await import('../api/gates');
	expect(TOLERANCE_CAP).toBe(0.05);
	const i = await run('intent.create', { title: 'New gates', state: 'working' });
	const loose = def('gates/cap-a.test.ts', '// a', { intent: i.id, tolerance: 0.06 });
	await expect(run('gate.define', loose)).rejects.toThrow(/tolerance_cap/);
	const ok = await run(
		'gate.define',
		def('gates/cap-b.test.ts', '// b', { intent: i.id, tolerance: 0.05 })
	);
	expect(ok.id).toBeTruthy();
	const byPerson = await run('gate.define', { ...loose, tolerance: 0.5 }, person);
	expect(byPerson.id).toBeTruthy();
});
