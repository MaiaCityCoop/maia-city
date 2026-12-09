// I-181 (rule 9 of I-175): no query per item. Counts, in api, an awaited database call (ctx.db.query,
// db.query, or a transaction's q(...)) inside the body of a for loop or a .map/.forEach/.flatMap
// callback: one round trip per row, which grows with the data. Read or write the set in one
// statement instead (WHERE id = ANY($1), INSERT ... SELECT unnest($1), a join). Each loop counts
// once. Ratchet: 14 on 2026-12-09 (most are per-item writes in batch jobs), only falls.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (dir: string): string[] => {
	try {
		return readdirSync(dir).flatMap((f) => {
			if (f === 'node_modules' || f.startsWith('.')) return [];
			const p = join(dir, f);
			return statSync(p).isDirectory() ? walk(p) : [p];
		});
	} catch {
		return []; // a folder this checkout does not have queries nothing
	}
};

const LOOP = /^\s*for\s*\(|\.(?:map|forEach|flatMap)\(\s*(?:async\s*)?\(?[\w,\s{}[\]]*\)?\s*=>/;
const QUERY = /\b(?:ctx\.db\.query|db\.query|q)\s*(?:<[^>]*>)?\(/;
const indent = (line: string) => line.length - line.trimStart().length;

let count = 0;
for (const f of walk('api')) {
	const path = f.replaceAll('\\', '/');
	if (!path.endsWith('.ts') || path.endsWith('.test.ts')) continue;
	const lines = readFileSync(f, 'utf8').split('\n');
	for (let i = 0; i < lines.length; i++) {
		if (lines[i].trim().startsWith('//') || !LOOP.test(lines[i])) continue;
		const own = indent(lines[i]);
		// The loop's body: the following lines indented deeper, up to the line that closes it.
		for (let j = i; j < lines.length; j++) {
			const l = lines[j];
			if (j > i && l.trim() && indent(l) <= own && !/^\s*[)}\].,]/.test(l)) break;
			const awaited = /\bawait\b/.test(l) || /\bawait\s*$/.test(lines[j - 1] ?? '');
			if (QUERY.test(l) && awaited && !l.trim().startsWith('//')) {
				count++;
				console.error(
					`${path}:${j + 1} queries once per item of the loop at line ${i + 1}: read or write the set in one statement (= ANY($1), unnest, a join) (rule 9, I-175).`
				);
				break;
			}
			if (j > i && indent(l) <= own && /^\s*[)}]/.test(l)) break;
		}
	}
}
console.log(count);
