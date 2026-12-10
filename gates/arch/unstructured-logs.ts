// I-180 (rule 32 of I-175): the API logs only through api/log.ts, one JSON line per event with a
// stable event name, its fields and the error spelled out, sensitive fields redacted. Counts console.*
// calls in api outside api/log.ts and the command-line entry points that talk to a person at a
// terminal (api/dev.ts, api/local.ts, api/migrate.ts, api/reset-env.ts). Use log(level, event,
// fields) instead. Must be 0.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('unstructured-logs');
