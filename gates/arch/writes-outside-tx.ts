// I-181 (rule 12 of I-175): a write of several steps happens in one transaction. Counts functions in
// api, scripts and mods that make more than one write (a .query(...) or q(...) call whose SQL starts
// with INSERT, UPDATE or DELETE, after an optional WITH), or a write inside a loop, outside a
// transaction: a failure between two writes leaves half of them. A function is inside one when it is
// handed to tx(...) or takes q, the query tx() hands it (api/ops/brain-store.ts). Wrap the writes in
// tx(ctx, async (q) => ...), or make them one statement (WITH ... INSERT ... UPDATE). api/migrations.ts
// runs its own BEGIN and COMMIT per file and is left out. Ratchet: only falls.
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
		return []; // a folder this checkout does not have writes nothing
	}
};

const SKIP = new Set(['api/migrations.ts']);
const EACH = new Set(['map', 'flatMap', 'forEach', 'reduce', 'filter', 'some', 'every', 'find']);
const WRITE = /^\s*(?:WITH\b[\s\S]*?\)\s*)?(?:INSERT|UPDATE|DELETE)\b/i;

const isQuery = (n: ts.Node): n is ts.CallExpression =>
	ts.isCallExpression(n) &&
	((ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'query') ||
		(ts.isIdentifier(n.expression) && n.expression.text === 'q'));

const sqlOf = (c: ts.CallExpression) => {
	const a = c.arguments[0];
	if (a && ts.isStringLiteralLike(a)) return a.text;
	if (a && ts.isTemplateExpression(a)) return a.head.text;
	return '';
};

const isLoop = (p: ts.Node) =>
	ts.isForStatement(p) ||
	ts.isForOfStatement(p) ||
	ts.isForInStatement(p) ||
	ts.isWhileStatement(p) ||
	ts.isDoStatement(p);

/** A callback of map and kin: its body runs once per item. */
const isEach = (fn: ts.Node) =>
	ts.isCallExpression(fn.parent) &&
	ts.isPropertyAccessExpression(fn.parent.expression) &&
	EACH.has(fn.parent.expression.name.text);

/** The function a write belongs to (callbacks of map and kin belong to their caller), and whether it repeats. */
function ownerOf(n: ts.Node): { fn: ts.Node | null; repeats: boolean } {
	let repeats = false;
	for (let p = n.parent; p; p = p.parent) {
		if (isLoop(p)) repeats = true;
		if (!ts.isFunctionLike(p)) continue;
		if (!isEach(p)) return { fn: p, repeats };
		repeats = true;
	}
	return { fn: null, repeats };
}

/** Handed to tx(...), or given the transaction's q. */
const inTx = (fn: ts.Node) =>
	(ts.isCallExpression(fn.parent) &&
		ts.isIdentifier(fn.parent.expression) &&
		fn.parent.expression.text === 'tx') ||
	(ts.isFunctionLike(fn) &&
		fn.parameters.some((p) => ts.isIdentifier(p.name) && p.name.text === 'q'));

let count = 0;
for (const f of ['api', 'scripts', 'mods'].flatMap(walk)) {
	if (!f.endsWith('.ts') || f.endsWith('.test.ts') || SKIP.has(f.replaceAll('\\', '/'))) continue;
	const sf = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true);
	const line = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
	const writes = new Map<ts.Node | null, { lines: number[]; repeats: boolean }>();
	const visit = (n: ts.Node): void => {
		if (isQuery(n) && WRITE.test(sqlOf(n))) {
			const { fn, repeats } = ownerOf(n);
			const w = writes.get(fn) ?? { lines: [], repeats: false };
			writes.set(fn, { lines: [...w.lines, line(n)], repeats: w.repeats || repeats });
		}
		ts.forEachChild(n, visit);
	};
	visit(sf);
	for (const [fn, w] of writes) {
		if ((w.lines.length < 2 && !w.repeats) || (fn && inTx(fn))) continue;
		count++;
		console.error(
			`${f}:${fn ? line(fn) : 1} writes at lines ${w.lines.join(', ')} outside a transaction: wrap them in tx(ctx, async (q) => ...) or make them one statement (rule 12, I-175).`
		);
	}
}
console.log(count);
