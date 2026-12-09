// I-181 (rule 11 of I-175): a list op pages. Reads the golden surface (test/golden/surface/ops/*.json,
// kept equal to the code by G-39) and counts query ops that return a collection (named *.list,
// *.library, *.history, *.log, *.journal, *.jobs, *.flows, *.orders, *.inbox, or *_list) whose input
// has no limit: they answer the whole table, which grows (gate.library already answered 324 KB on
// 2026-12-09). Add limit (and a cursor) to the op's input and LIMIT to its query. intent.queue is
// bounded by its own rule (G-196). Ratchet: 12 on 2026-12-09, only falls.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'test/golden/surface/ops';
const COLLECTION = /\.(?:list|library|history|log|journal|jobs|flows|orders|inbox)$|_list$/;
const BOUNDED = new Set(['intent.queue']);

type Op = { name: string; kind: string; input?: { properties?: Record<string, unknown> } };

let names: string[] = [];
try {
	names = readdirSync(DIR).filter((f) => f.endsWith('.json'));
} catch {
	names = []; // a checkout without the golden surface has no ops to page
}
let count = 0;
for (const file of names) {
	const op = JSON.parse(readFileSync(join(DIR, file), 'utf8')) as Op;
	if (op.kind !== 'query' || !COLLECTION.test(op.name) || BOUNDED.has(op.name)) continue;
	if (op.input?.properties && 'limit' in op.input.properties) continue;
	count++;
	console.error(
		`${op.name} (${DIR}/${file}) returns a collection without a limit: add limit (and a cursor) to its input and LIMIT to its query (rule 11, I-175).`
	);
}
console.log(count);
