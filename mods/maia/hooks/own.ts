// I-64: a worker owns its intent until it is merged, not until the PR opens. Pure decisions the
// mod's worker loop acts on: which intent a new PR belongs to, and what to do with a held claim.
import type { HeldClaim } from '../types';

export type PrCheck = { name: string; state: 'passed' | 'failed' | 'running' | 'missing' | string };
export type PrFacts = { conflict: boolean; review: boolean; queued: boolean; checks: PrCheck[] };
export type OwnerStep =
	{ do: 'release'; why: string } | { do: 'work'; reason: string; prompt: string } | { do: 'wait' };

/** States in which the work is merged (or dropped): the claim has nothing left to do. */
const DONE = new Set(['merged', 'proposal', 'shipping', 'live', 'archived']);

/** True when a command opens a PR: scripts/pr.ts (I-124, as avenMAIA) or, still, gh's own create. */
export function opensPr(command: string): boolean {
	return /\bscripts\/pr\.ts\b|\bgh\s+pr\s+create\b/.test(command);
}

/** True when a PR-opening command names the intent in its title, body or branch (I-64, i-64). */
export function namesIntent(command: string, name: string): boolean {
	const n = name.replace(/^i-/i, '');
	return new RegExp(`\\bi-${n}(?!\\d)`, 'i').test(command);
}

/** What the worker does next with a held claim, given the intent and its PR's facts. */
export function ownerStep(
	held: HeldClaim,
	intent: { state: string; pr_number: number | null },
	facts: PrFacts | undefined,
	lastReason: string | null
): OwnerStep {
	if (DONE.has(intent.state)) return { do: 'release', why: `${held.name} is ${intent.state}` };
	if (!intent.pr_number || !facts) return { do: 'wait' };
	const failed = facts.checks.filter((c) => c.state === 'failed').map((c) => c.name);
	const reason = facts.conflict
		? 'merge conflict'
		: failed.length
			? `failed: ${failed.join(', ')}`
			: null;
	if (!reason || reason === lastReason) return { do: 'wait' };
	const pr = `#${intent.pr_number}`;
	const fix = facts.conflict
		? 'Merge origin/main into its branch (never rebase or force-push), resolve the conflicts and push.'
		: 'Read the failing runs (gh pr checks), fix the cause on its branch and push.';
	return {
		do: 'work',
		reason,
		prompt: `PR ${pr} for ${held.name} "${held.title}" has a ${reason}. ${fix} You still own ${held.name} until ${pr} is merged; do not merge it yourself.`
	};
}
