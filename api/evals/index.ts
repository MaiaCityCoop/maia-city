// I-223: the rule evals as one module: the fixed set, its check and scoring (rule-set.ts), and one
// play through avenMAIA's model (rule-run.ts), which live's outbox runs for the rule-evals actor.
export { playOne } from './rule-run';
export { type Play, plays, SCORES_PATH, score, SET, setKey } from './rule-set';
