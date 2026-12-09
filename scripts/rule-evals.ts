// I-212: records the rule-eval scores for the gate to read without network. Every task of the
// fixed set (test/evals/rule-set.json) is played through ask() with avenMAIA's model (api/config.ts),
// with and without its rule, and the share passed is written to test/evals/rule-scores.json.
//   REDPILL_API_KEY=... bun scripts/rule-evals.ts
// Re-run after changing the set, a rule's text or the model, and commit the recording.
import { writeFileSync } from 'node:fs';
import { getAiGateway } from '../api/ai';
import { config } from '../api/config';
import { runSet } from '../test/evals/rule-run';
import { loadSet, SCORES_FILE } from '../test/evals/rule-set';

const gateway = getAiGateway();
if (!gateway)
	throw new Error('no model key in this environment: the evals ask the model of api/config.ts');
const scores = await runSet(gateway, loadSet(), config.ai.model);
writeFileSync(SCORES_FILE, JSON.stringify(scores, null, '\t') + '\n');
for (const [gate, s] of Object.entries(scores.rules))
	console.log(`${gate}: ${s.with} with, ${s.without} without (${s.runs} runs)`);
