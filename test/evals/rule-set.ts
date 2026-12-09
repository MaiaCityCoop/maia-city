// I-212: the fixed rule-eval set, how a task is checked, how the set is run through ask() and
// how the recording is read. Pure, so the gate (gates/evals/rule-lift.ts) loads no app config;
// test/evals/rule-run.ts plays the set through ask() for the recorder (scripts/rule-evals.ts).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** A call the agent must (or must not) make: its tool, and a pattern one of its arguments matches. */
export type Expect = { tool: string; arg?: string; has?: string };
export type Task = {
	task: string;
	/** What a stand-in tool answers, by tool name; anything else answers { ok: true }. */
	answers?: Record<string, unknown>;
	must: Expect[];
	mustNot?: Expect[];
};
export type Rule = { gate: string; text: string; tasks: Task[] };
export type RuleSet = { version: number; repeats: number; rules: Rule[] };
/** Per rule: the share of task runs passed with and without it, over `runs` runs each. */
export type Score = { hash: string; with: number; without: number; runs: number };
export type Scores = { model: string | null; version: number; rules: Record<string, Score> };
export type Call = { tool: string; args: Record<string, unknown> };

export const SET_FILE = new URL('rule-set.json', import.meta.url);
export const SCORES_FILE = new URL('rule-scores.json', import.meta.url);
export const loadSet = (): RuleSet => JSON.parse(readFileSync(SET_FILE, 'utf8'));

/** A score holds only for the rule text and tasks it was taken on. */
export const ruleHash = (r: Rule) =>
	createHash('sha256')
		.update(JSON.stringify({ text: r.text, tasks: r.tasks }))
		.digest('hex');

const matches = (e: Expect, c: Call) => {
	if (c.tool !== e.tool) return false;
	if (!e.has) return true;
	const value = e.arg ? c.args[e.arg] : c.args;
	return new RegExp(e.has).test(typeof value === 'string' ? value : JSON.stringify(value ?? ''));
};

/** Passed: every must is met by some call and no call meets a mustNot. */
export const checkTask = (t: Task, calls: Call[]) =>
	t.must.every((e) => calls.some((c) => matches(e, c))) &&
	!(t.mustNot ?? []).some((e) => calls.some((c) => matches(e, c)));

/** The rules of the set whose recording is missing, stale or shows no lift. */
export const noLift = (set: RuleSet, scores: Scores) =>
	set.rules
		.filter((r) => {
			const s = scores.rules[r.gate];
			return !s || s.hash !== ruleHash(r) || s.with - s.without <= 0;
		})
		.map((r) => r.gate);
