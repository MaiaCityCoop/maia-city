// I-336: the Forge port: what live asks of GitHub, every method required, and fakeForge, which
// builds a whole one from the methods a test gives. api/forge.ts is its GitHub App adapter.
import type { PrFacts } from '../src/lib/waiting';
import type { PrWrite } from './forge-pr';
import type { RevertResult, RevertWrite } from './forge-revert';
import type { TreeEntry } from './gates';
import type { Statement } from './provenance';
import type { Action, Facts } from './reconcile';
import type { Ruleset } from './rulesets';

export type Check = {
	sha: string;
	name: string;
	conclusion: 'success' | 'failure';
	title: string;
	summary: string;
};
export type Forge = {
	check(c: Check): Promise<void>;
	/** I-61: what these PRs wait on, by number. */
	pulls(numbers: number[]): Promise<Record<number, PrFacts>>;
	/** I-66: a commit's tree and parents, so the judge can tell when a tree was already judged. */
	commit(sha: string): Promise<{ tree: string; parents: string[] }>;
	/** I-239: a commit's whole git tree (paths, types, modes, object ids); throws when truncated. */
	tree(sha: string): Promise<TreeEntry[]>;
	/** I-94: the commits a branch or commit holds, newest first, up to pages of 100. */
	history(ref: string, pages: number): Promise<string[]>;
	/** I-81: starts a workflow by repository_dispatch (release-signed starts the promotion). */
	dispatch(event: string, payload: Record<string, unknown>): Promise<void>;
	/** I-161: a PR's title, which names its intent ("... (I-123)"). */
	title(pr: number): Promise<string>;
	/** I-204: the branch a PR comes from, to tell the claim holder's PR from another session's. */
	branch(pr: number): Promise<string>;
	/** I-228: the files a commit changes against a base (GitHub's three-dot compare). */
	compare(base: string, head: string): Promise<{ path: string; status: string }[]>;
	/** I-228: one file's bytes at a commit. */
	raw(path: string, sha: string): Promise<Uint8Array>;
	/**
	 * I-251: switches GitHub's squash auto-merge on for a PR; one GitHub refuses because it is
	 * already clean to merge is merged at the head live saw.
	 */
	autoMerge(pr: AutoMerge): Promise<'enabled' | 'merged'>;
	/** I-299: opens (or updates, and marks ready) the PR of an intent's branch as the App. */
	openPr(o: PrWrite): Promise<number>;
	/** I-321: reverts the commit a red run blamed on revert/pr-<n> and opens its PR as the App. */
	revert(r: RevertWrite): Promise<RevertResult>;
	/** I-252: what the healing pass reads: branch heads, open PRs, recent workflow runs. */
	pipelineFacts(): Promise<Pick<Facts, 'branches' | 'runs'> & { prs: OpenPr[] }>;
	/** I-319: every open PR with its snapshot, in one call: the fallback refresh of pr_facts. */
	openPulls(): Promise<OpenPr[]>;
	/** I-252: carries out one healing action (an alarm is live's to raise, not GitHub's). */
	heal(a: Exclude<Action, { do: 'alarm' }>): Promise<void>;
	/** I-274: when each workflow run created since then started and ended (read-only). */
	runTimes(since: number): Promise<RunTime[]>;
	/** I-255: the repository's rulesets on GitHub, each read whole. */
	rulesets(): Promise<Ruleset[]>;
	/** I-255: the attestation statements GitHub holds for a sha256 digest; none is []. */
	attestations(digest: string): Promise<Statement[]>;
};

/** I-319: an open PR as the pass plans from it; facts is its snapshot, absent on a planted PR. */
export type OpenPr = Facts['prs'][number] & { facts?: PrFacts };

/** I-274: one workflow run's timing, in ms since the epoch; ended is null while it runs. I-273: queued
 * holds each of its jobs' runner wait in ms, read only for the newest completed runs (JOB_SAMPLE). */
export type RunTime = { id: number; started: number; ended: number | null; queued?: number[] };

/** I-251: a PR live switches auto-merge on for: its number, GraphQL node id and head. */
export type AutoMerge = { number: number; node: string; head: string };

/**
 * I-336: a whole Forge for tests, from the methods a test fakes; one it did not fake throws its
 * name when called, so a test never passes on a method it forgot.
 */
export function fakeForge(overrides: Partial<Forge>): Forge {
	const missing = (name: keyof Forge) => () => Promise.reject(new Error(`fake_forge: ${name}`));
	const whole: Forge = {
		check: missing('check'),
		pulls: missing('pulls'),
		commit: missing('commit'),
		tree: missing('tree'),
		history: missing('history'),
		dispatch: missing('dispatch'),
		title: missing('title'),
		branch: missing('branch'),
		compare: missing('compare'),
		raw: missing('raw'),
		autoMerge: missing('autoMerge'),
		openPr: missing('openPr'),
		revert: missing('revert'),
		openPulls: missing('openPulls'),
		pipelineFacts: missing('pipelineFacts'),
		heal: missing('heal'),
		runTimes: missing('runTimes'),
		rulesets: missing('rulesets'),
		attestations: missing('attestations')
	};
	return { ...whole, ...overrides };
}
