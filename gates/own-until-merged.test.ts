// G (I-64) A worker owns its intent until it is merged, not until the PR opens. 2026-12-07: 45 PRs
// merged in 9.3 h, median 8 min open to merge but p80 32 and max 104, because the mod released the
// claim when the PR opened (I-36): every conflict or red check waited for the orchestrator to see
// it and message a worker. And a PR opened for other work was recorded on whatever was claimed
// (#175 on I-60, #178 on I-64). Now:
// - a PR is recorded only on the intent its title or branch names;
// - opening it keeps the claim; the mod hands a conflicting or failing PR back to the session as
//   work, once per new reason; merged (or archived), the claim is released for the next intent.
// I-245: live itself ends the claim when the intent is merged or archived, for every client
// (gates/claim-ends-at-merge.test.ts); the mod's release then only clears its own record (the
// server call is a harmless not_holder).
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { namesIntent, ownerStep } from '../mods/maia/hooks/own';

const held = { intent: 'i-64', name: 'I-64', title: 'Own it', token: 3, expiresAt: '' };
const pr = (more: Record<string, unknown> = {}) => ({
	conflict: false,
	review: false,
	queued: false,
	checks: [
		{ name: 'ci', state: 'passed' as const },
		{ name: 'gates / gates', state: 'passed' as const }
	],
	...more
});

test('a PR is recorded only on the intent its title or branch names', () => {
	expect(namesIntent('gh pr create --title "Own it until merged (I-64)" --body x', 'I-64')).toBe(
		true
	);
	expect(namesIntent('gh pr create --head aven/i-64-own --title x', 'I-64')).toBe(true);
	expect(namesIntent('gh pr create --title "Promote passes the token (I-63)"', 'I-64')).toBe(false);
	expect(namesIntent('gh pr create --title "Fix I-640 things"', 'I-64')).toBe(false);
	expect(namesIntent('gh pr create --title x --body y', 'I-64')).toBe(false);
});

test('merged or archived: the claim is released for the next intent', () => {
	for (const state of ['merged', 'proposal', 'shipping', 'live', 'archived'])
		expect(ownerStep(held, { state, pr_number: 9 }, pr(), null).do).toBe('release');
});

test('a conflict or a failed check goes back to the session as work, once per reason', () => {
	const conflict = ownerStep(
		held,
		{ state: 'working', pr_number: 9 },
		pr({ conflict: true }),
		null
	);
	expect(conflict.do).toBe('work');
	expect(conflict.do === 'work' && conflict.prompt).toMatch(/#9.*merge conflict/i);
	expect(conflict.do === 'work' && conflict.prompt).toMatch(/merge.*main/i);
	expect(
		ownerStep(held, { state: 'working', pr_number: 9 }, pr({ conflict: true }), 'merge conflict').do
	).toBe('wait');
	const red = ownerStep(
		held,
		{ state: 'working', pr_number: 9 },
		pr({ checks: [{ name: 'gates / gates', state: 'failed' }] }),
		'merge conflict'
	);
	expect(red.do === 'work' && red.prompt).toContain('gates / gates');
});

test('running, queued, waiting for a person, or no PR yet: keep the claim and wait', () => {
	const w = (facts: ReturnType<typeof pr> | undefined, pr_number: number | null = 9) =>
		ownerStep(held, { state: 'working', pr_number }, facts, null).do;
	expect(w(pr({ checks: [{ name: 'ci', state: 'running' }] }))).toBe('wait');
	expect(w(pr({ queued: true }))).toBe('wait');
	expect(w(pr({ review: true }))).toBe('wait');
	expect(w(pr())).toBe('wait');
	expect(w(undefined)).toBe('wait');
	expect(w(pr({ conflict: true }), null)).toBe('wait');
});

test('the mod keeps the claim when the PR opens and works the PR until merged', () => {
	const src = readFileSync('mods/maia/hooks/register.tsx', 'utf8');
	const prHook = src.slice(src.indexOf("on('tool.call', { tool: 'Bash' }"));
	expect(prHook.slice(0, prHook.indexOf('\n\t});'))).not.toMatch(/release\(/);
	expect(src).toMatch(/namesIntent\(/);
	expect(src).toMatch(/ownerStep\(/);
	expect(src).toContain("'intent.pr_status'");
	expect(src).not.toMatch(/When the PR is open you are done/);
});
