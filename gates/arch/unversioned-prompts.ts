// I-182 (rule 57 of I-175): every prompt a model reads is a versioned entry of api/prompts.ts
// (id and version, its text locked by hash in test/golden/prompts.json), and only api/ai.ts turns
// one into a system message. Counts system messages written anywhere else in api, scripts, mods
// and src: { role: 'system', ... }. Give ask() a prompt from api/prompts.ts, or a mid-turn note
// through note(), instead. Must be 0.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('unversioned-prompts');
