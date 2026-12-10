// I-183 (rule 1 of I-175): a route is a door, not a room. Files in api/routes check the request and
// hand it to an op (runOp or an op module's function); the work, and every read or write of data,
// lives in the op. Counts lines in api/routes that reach the database: SQL text, a database handle
// (getAdapters, .db, .query(, tx() or an import of api/adapters). Move that line into an op. Must be 0.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('route-logic');
