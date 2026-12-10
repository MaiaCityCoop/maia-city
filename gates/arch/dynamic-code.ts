// I-178 (rule 23 of I-175): no code is built from text at run time. Counts eval(...),
// new Function(...), Function(...) called as a constructor, setTimeout/setInterval given a string,
// and node:vm's runIn*Context/Script in api, src, scripts, mods and db. Must be 0: write the code,
// or look the behaviour up in a table of functions.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('dynamic-code');
