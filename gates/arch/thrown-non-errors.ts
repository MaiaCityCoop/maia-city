// I-180 (rule 31 of I-175): one error taxonomy. What is thrown is an Error: an OpError (api/ops/
// registry.ts) when the caller can act on it (a status and a code it sees), any other Error for a
// fault (answered as internal and logged). Counts, in api, scripts, mods and src, throws of anything
// else: a string, a template, a number, an object or array literal, null or undefined, which carry
// no stack and no code. Throw new OpError(status, code) or new Error(message). Must be 0.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('thrown-non-errors');
