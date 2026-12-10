// I-181 (rule 10 of I-175): a query names the columns it reads. Counts, in api, SELECT * and alias.*
// read straight from a table (SELECT * FROM a_table, SELECT m.* ... FROM a_table m): a new column then
// flows into every caller unseen, and a heavy one (a tsvector, a blob) travels where nobody asked
// for it. SELECT * over a subquery whose columns are already named, SELECT * FROM (...), is fine.
// Name the columns, or a constant that names them (MEMORY_ROW, INTENT_ROW). Must be 0.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('select-star');
