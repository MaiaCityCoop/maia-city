// I-212, I-223: the fixed rule-eval set, how a task is checked, which plays a run makes and how
// they are scored. Pure, so the gate (gates/evals/rule-lift.ts) loads no app config; the actor on
// live (api/ops/rule-evals-actor.ts) plays the set one play at a time through api/evals/rule-run.ts
// and proposes the recording (test/evals/rule-scores.json) by PR.
import { createHash } from 'node:crypto';
import set from './rule-set.json';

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

/** The set as committed; a change to it ships with a deploy, which the actor records anew. */
export const SET: RuleSet = set;
/** Where the recording is committed (by the actor's PR) and read (by the gate). */
export const SCORES_PATH = 'test/evals/rule-scores.json';

/** A score holds only for the rule text and tasks it was taken on. */
export const ruleHash = (r: Rule) =>
	createHash('sha256')
		.update(JSON.stringify({ text: r.text, tasks: r.tasks }))
		.digest('hex');

/** What a recording was taken on: the whole set and the model. */
export const setKey = (s: RuleSet, model: string | null) =>
	createHash('sha256')
		.update(JSON.stringify({ set: s, model }))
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

/** One play: a task of a rule, one of its repeats, with the rule as context or without it. */
export type Play = { id: string; gate: string; task: number; repeat: number; rule: boolean };

/** Every play of a run, in order; the id names it (G-10/0/2/with). */
export const plays = (s: RuleSet): Play[] =>
	s.rules.flatMap((r) =>
		r.tasks.flatMap((_, task) =>
			Array.from({ length: s.repeats }, (_, repeat) =>
				[true, false].map((rule) => ({
					id: `${r.gate}/${task}/${repeat}/${rule ? 'with' : 'without'}`,
					gate: r.gate,
					task,
					repeat,
					rule
				}))
			).flat()
		)
	);

/** The recording of a run: per rule, the share of its plays passed with and without it. */
export function score(s: RuleSet, passed: Record<string, boolean>, model: string | null): Scores {
	const all = plays(s);
	const rules: Record<string, Score> = {};
	for (const r of s.rules) {
		const mine = all.filter((p) => p.gate === r.gate);
		const share = (rule: boolean) => {
			const ps = mine.filter((p) => p.rule === rule);
			return ps.filter((p) => passed[p.id]).length / ps.length;
		};
		rules[r.gate] = {
			hash: ruleHash(r),
			with: share(true),
			without: share(false),
			runs: r.tasks.length * s.repeats
		};
	}
	return { model, version: s.version, rules };
}

/** The rules of the set whose recording is missing, stale or shows no lift. */
export const noLift = (s: RuleSet, scores: Scores) =>
	s.rules
		.filter((r) => {
			const sc = scores.rules[r.gate];
			return !sc || sc.hash !== ruleHash(r) || sc.with - sc.without <= 0;
		})
		.map((r) => r.gate);
