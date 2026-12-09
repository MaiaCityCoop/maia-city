// I-181 (rule 9 of I-175): no query in a loop (N+1). Counts database calls (a .query(...) method,
// or q(...), the query a tx() callback is handed) made inside a for, while or do loop, or inside a
// callback of map, flatMap, forEach, reduce, filter, some, every or find, in api, scripts and mods.
// Ask once for the whole set instead: WHERE id = ANY($1), INSERT ... SELECT FROM unnest($1, $2),
// UPDATE ... FROM unnest(...). api/migrations.ts runs one migration file at a time by design (G-40)
// and is left out. Ratchet: only falls. Every one is printed with its file and line.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const walk = (dir: string): string[] => {
	try {
		return readdirSync(dir).flatMap((f) => {
			if (f === 'node_modules' || f.startsWith('.')) return [];
			const p = join(dir, f);
			return statSync(p).isDirectory() ? walk(p) : [p];
		});
	} catch {
		return []; // a folder this checkout does not have makes no query
	}
};

const SKIP = new Set(['api/migrations.ts']);
const EACH = new Set(['map', 'flatMap', 'forEach', 'reduce', 'filter', 'some', 'every', 'find']);

const isQuery = (n: ts.Node): n is ts.CallExpression =>
	ts.isCallExpression(n) &&
	((ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'query') ||
		(ts.isIdentifier(n.expression) && n.expression.text === 'q'));

/** The loop a node runs in inside its own function, if any. */
function loopOf(n: ts.Node): ts.Node | null {
	for (let p = n.parent; p; p = p.parent) {
		if (
			ts.isForStatement(p) ||
			ts.isForOfStatement(p) ||
			ts.isForInStatement(p) ||
			ts.isWhileStatement(p) ||
			ts.isDoStatement(p)
		)
			return p;
		if (!ts.isFunctionLike(p)) continue;
		const call = p.parent;
		const each =
			ts.isCallExpression(call) &&
			ts.isPropertyAccessExpression(call.expression) &&
			EACH.has(call.expression.name.text);
		return each ? call : null;
	}
	return null;
}

let count = 0;
for (const f of ['api', 'scripts', 'mods'].flatMap(walk)) {
	if (!f.endsWith('.ts') || f.endsWith('.test.ts') || SKIP.has(f.replaceAll('\\', '/'))) continue;
	const sf = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true);
	const line = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
	const visit = (n: ts.Node): void => {
		const loop = isQuery(n) ? loopOf(n) : null;
		if (loop) {
			count++;
			console.error(
				`${f}:${line(n)} queries inside the loop at line ${line(loop)}: ask once for the whole set (= ANY($1), unnest) instead (rule 9, I-175).`
			);
		}
		ts.forEachChild(n, visit);
	};
	visit(sf);
}
console.log(count);
