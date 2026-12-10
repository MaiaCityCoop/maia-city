// I-217: the maia mod keeps only what nothing else carries yet. Cloud workers fired by live (I-215,
// cloud/worker.md) take delegated intents, own them until merged and open their PRs through
// scripts/pr.ts, which live links by branch (I-204); the board on the web shows the queue; the
// 'Maia dreaming' cloud task dreams through the connector (brain.dream_claim, claude_only). So the
// mod's local worker loop, the board in its pane (Take, the queue), its PR recording, its per-turn trace notes
// and its dreaming are gone. What stays: live's rules and the wake as context (I-214, I-100), the
// cue (I-109), the held claim's heartbeat and inbox (I-26) and session files with their switch
// in the /maia pane (I-54).
import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const MOD = 'mods/maia';
const src = () => readFileSync(`${MOD}/hooks/register.tsx`, 'utf8');

test('the worker loop, the board view, the owner loop and the dream brief are gone', () => {
	for (const f of ['board.ts', 'own.ts', 'dream.ts'])
		expect(existsSync(`${MOD}/hooks/${f}`), `${f} is still in the mod`).toBe(false);
	const s = src();
	expect(s).not.toMatch(/maia-worker|maia worker/i);
	expect(s).not.toMatch(/function (tick|workerTick|ownTick|take|refresh|reportTurn)\b/);
	expect(s).not.toContain("'intent.queue'");
	expect(s).not.toContain("'intent.pr_status'");
});

test('the pane keeps only the held claim and the session-files switch: the board lives on the web', () => {
	const s = src();
	expect(s).not.toMatch(/Take |Delegated to Claude|Ready to build|Refresh/);
	expect(s).toMatch(/key="media"/);
	const types = readFileSync(`${MOD}/types/index.d.ts`, 'utf8');
	expect(types).not.toMatch(/BoardState|WorkerState|ReadyIntent|board:|worker:/);
});

test('the mod neither records PRs nor writes trace notes: live links PRs by branch', () => {
	const s = src();
	expect(s).not.toContain("'trace.append'");
	expect(s).not.toMatch(/pr_number/);
	expect(s).not.toMatch(/tool: 'Bash'/);
});

test('only the cloud task dreams: nothing in the mod asks for a dream', () => {
	for (const f of readdirSync(`${MOD}/hooks`))
		expect(readFileSync(`${MOD}/hooks/${f}`, 'utf8'), f).not.toMatch(/dream_claim|dreamTick/);
});

test('what nothing else carries yet stays: rules, wake, cue, heartbeat, inbox, session files', () => {
	const s = src();
	expect(s).toMatch(/on\('prompt\.context'[\s\S]*RULES_BLOCK[\s\S]*maiaBrain/);
	expect(s).toMatch(/on\('prompt\.submit'[\s\S]*cue\(/);
	expect(s).toMatch(/'intent\.heartbeat'/);
	expect(s).toMatch(/deliverInbox\(/);
	expect(s).toMatch(/attachMedia\(/);
	expect(s).toMatch(/tool: 'SendUserFile'/);
});
