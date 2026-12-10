// I-181 (rule 15 of I-175): a request never waits on the disk synchronously. Counts, in api, the
// blocking node:fs calls (readFileSync, writeFileSync, existsSync, statSync, mkdirSync,
// and the rest of the *Sync family) outside the local entry points that set up a run before any
// request (api/dev.ts, api/local.ts, api/migrate.ts, api/reset-env.ts) and the PGlite adapter's disk
// store, which runs only locally. Use node:fs/promises or Bun.file. Must be 0.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('sync-fs-in-api');
