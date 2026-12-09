// I-213: the one list of the checks GitHub requires before a branch moves. Everything else is
// derived from it: the names the judge posts (api/forge.ts), the branch rules
// (.github/rulesets/checks-*.json, written by `bun scripts/rulesets.ts write`), what the
// reconcile pass expects on a promotion, and the gate that proves each check is posted where it
// is required (gates/required-checks.test.ts). A check is pinned to the App that posts it, so no
// status from another token can stand in for it. No imports: the CI jobs read it without
// `bun install`.

/** GitHub Actions: checks named after a workflow job. */
export const ACTIONS_APP = 15368;
/** The avenMAIA App, the judge's voice on GitHub. */
export const MAIA_APP = 6094862;

export type Branch = 'main' | 'next' | 'live';

export const CHECK = {
	/** gates.yml through gate-runner.yml's report job, on each PR into main. */
	gates: { name: 'gates / gates', app: ACTIONS_APP, on: ['main'] },
	/** ci.yml's ci job, on each PR into main. */
	ci: { name: 'ci', app: ACTIONS_APP, on: ['main'] },
	/** The judge, when a PR's gate run ends: every planned gate reported and passed (I-53). */
	judge: { name: 'maia judge', app: MAIA_APP, on: ['main'] },
	/** CI passed this tree on main (I-68): posted on next's head; a live promotion carries it. */
	carried: { name: 'maia ci', app: MAIA_APP, on: ['next', 'live'] },
	/** A person signed the release this next commit is, with their passkey (I-11, I-213). */
	release: { name: 'maia release', app: MAIA_APP, on: ['live'] }
} as const satisfies Record<string, { name: string; app: number; on: readonly Branch[] }>;

export type CheckKey = keyof typeof CHECK;

/**
 * I-246: the workflows the reconcile pass heals, by their `name:`, and its key for each. Only a
 * completed run of one of these wakes Reconcile (api/ops/github-events.ts); its own never does.
 */
export const HEALED_WORKFLOWS = { CI: 'ci', Gates: 'gates', Deploy: 'deploy' } as const;
export const BRANCHES: readonly Branch[] = ['main', 'next', 'live'];

/** The checks a branch requires, in the order of CHECK. */
export const requiredOn = (branch: string) =>
	Object.values(CHECK).filter((c) => (c.on as readonly string[]).includes(branch));
