// I-240: on a PR a ratchet judges the PR's own change. The merge commit's first parent is the
// main commit the PR was measured against (its merge base on main); a value no worse than main's
// verdict there passes, even when main's baseline tightened meanwhile. Over the rule's own target
// still fails, and on main the baseline stays the ratchet (G-2).
import { beforeAll, expect, test } from 'bun:test';
import type { CiClaims } from '../api/ci';
import { judgeChange } from '../api/gates';
import { activeGate } from '../test/helpers/active-gate';
import { b64, claims, gateDef, recordingForge } from '../test/helpers/fixtures';
import { useLocal } from '../test/helpers/local';

let gate: { id: string; def_hash: string };
const parents = new Map<string, string[]>();
const { forge } = recordingForge({
	commit: async (sha) => ({ tree: `tree-${sha}`, parents: parents.get(sha) ?? [] })
});
const { ci, actors } = useLocal('merge-base', { forge });

beforeAll(async () => {
	gate = await activeGate(
		actors.agent,
		gateDef('gates/x.ts', {
			title: 'Long files',
			runner: 'metric',
			rule: '<= 100',
			scope: 'global',
			source: { base64: b64('ratchet merge base') }
		})
	);
});

const sha = (c: string) => c.repeat(40);
const report = async (c: CiClaims, value: number) => {
	await ci('gate.plan', {}, c);
	const { results } = await ci(
		'gate.reports',
		{ reports: [{ sandboxed: true, gate_id: gate.id, def_hash: gate.def_hash, value }] },
		c
	);
	if (results[0].error) throw new Error(results[0].error);
	return results[0].verdict as { pass: boolean; limit: number };
};
const main = (c: string) => claims.main(sha(c), { runId: `main-${c}` });
const pr = (c: string, base: string, n = 7001) => {
	parents.set(sha(c), [sha(base), sha('9')]);
	return claims.pr(n, sha(c), { runId: `pr-${c}` });
};

test('the rule: no worse than the merge base passes, never past the target', () => {
	expect(judgeChange('<= 100', 10, 8, 10).pass).toBe(true);
	expect(judgeChange('<= 100', 11, 8, 10).pass).toBe(false);
	expect(judgeChange('<= 100', 10, 8, null).pass).toBe(false);
	expect(judgeChange('<= 100', 150, 8, 150).pass).toBe(false);
	expect(judgeChange('>= 0.8', 0.85, 0.9, 0.85).pass).toBe(true);
	expect(judgeChange('>= 0.8', 0.84, 0.9, 0.85).pass).toBe(false);
	expect(judgeChange('== 0', 1, null, 1).pass).toBe(false);
	expect(judgeChange('<= 100', 10, 8, 10).limit).toBe(10);
});

test("growth main made meanwhile does not turn a PR red; the PR's own growth does", async () => {
	expect((await report(main('a'), 10)).pass).toBe(true);
	expect((await report(main('b'), 8)).pass).toBe(true);
	// The PR's merge commit sits on a (10); the PR itself added nothing.
	expect((await report(pr('c', 'a'), 10)).pass).toBe(true);
	// The PR grew it by one over its merge base.
	expect((await report(pr('d', 'a'), 11)).pass).toBe(false);
	// A merge base main never judged: the baseline decides, as before.
	expect((await report(pr('e', '5'), 10)).pass).toBe(false);
});

test('main stays the ratchet', async () => {
	expect((await report(main('f'), 9)).pass).toBe(false);
});
