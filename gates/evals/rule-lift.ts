// G (I-212) Guideline rules that show no lift: the rules of the fixed task set
// (api/evals/rule-set.json) whose recorded score (test/evals/rule-scores.json, proposed by live's
// rule-evals actor with the model of api/config.ts, I-223) is missing, was taken on another text of
// the rule, or shows the agent passing no more tasks with the rule than without it. No network:
// the gate reads the recording and never calls a model. A rule that shows no lift is a candidate
// to cut or to turn into a measured gate. A ratchet: it may only fall.
import { existsSync, readFileSync } from 'node:fs';
import { noLift, type RuleSet, type Scores } from '../../api/evals/rule-set';

/** Read from the working directory: the runner starts measures at the repository root. */
const set: RuleSet = JSON.parse(readFileSync('api/evals/rule-set.json', 'utf8'));
const scores: Scores = existsSync('test/evals/rule-scores.json')
	? JSON.parse(readFileSync('test/evals/rule-scores.json', 'utf8'))
	: { model: null, version: set.version, rules: {} };

const without = noLift(set, scores);
for (const gate of without)
	console.error(`${gate}: no recorded lift (live's rule-evals actor records it)`);
console.log(without.length);
