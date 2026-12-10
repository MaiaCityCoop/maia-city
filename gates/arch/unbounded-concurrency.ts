// I-181 (rule 13 of I-175): no unbounded fan-out. Counts, in api and scripts, Promise.all or
// Promise.allSettled over xs.map(async ...): one promise per item, all at once, as many as the data
// holds (a thousand rows, a thousand open connections or calls). Run them in fixed-size batches, or
// one statement for the set. Must be 0.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('unbounded-concurrency');
