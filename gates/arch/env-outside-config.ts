// I-179 (rule 21 of I-175): the environment is read in one place. Counts reads of process.env,
// Bun.env and import.meta.env in api and src outside api/config.ts (the one config module, with
// getters for secrets), src/env.ts (the build-time public variables) and the local entry points
// that set up a run (api/dev.ts, api/local.ts). Add a field or getter to api/config.ts and read
// config instead. Must be 0. Scripts and mods are command-line entry points with their own
// environment, and are not counted.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('env-outside-config');
