// I-181 (rule 13 of I-175): no unbounded promise concurrency. Counts Promise.all, allSettled, any
// and race handed a .map(...) or .flatMap(...) over anything but an array literal, in api, scripts,
// mods and src (.ts and .svelte): one promise per item puts as many requests in flight as there
// are items. Run them through inParallel(items, limit, f) (scripts/pool.ts), which keeps at most
// `limit` in flight and answers in the items' order; a fixed handful written out as [a(), b()] is
// fine. Must be 0. Every one is printed with its file and line.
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
		return []; // a folder this checkout does not have starts nothing
	}
};

const COMBINATORS = new Set(['all', 'allSettled', 'any', 'race']);

/** A Svelte file's script blocks in place, everything else blanked, so lines still match. */
function scriptOf(f: string, src: string) {
	if (!f.endsWith('.svelte')) return src;
	let out = src.replace(/[^\n]/g, ' ');
	for (const m of src.matchAll(/(<script[^>]*>)([\s\S]*?)<\/script>/g)) {
		const at = (m.index ?? 0) + m[1].length;
		out = out.slice(0, at) + m[2] + out.slice(at + m[2].length);
	}
	return out;
}

/** A map over a list of unknown length: xs.map(...), not [a, b].map(...). */
const mapsUnbounded = (e: ts.Expression) =>
	ts.isCallExpression(e) &&
	ts.isPropertyAccessExpression(e.expression) &&
	['map', 'flatMap'].includes(e.expression.name.text) &&
	!ts.isArrayLiteralExpression(e.expression.expression);

let count = 0;
for (const f of ['api', 'scripts', 'mods', 'src'].flatMap(walk)) {
	if (!/\.(ts|svelte)$/.test(f) || f.endsWith('.test.ts') || f.endsWith('.d.ts')) continue;
	const sf = ts.createSourceFile(
		f,
		scriptOf(f, readFileSync(f, 'utf8')),
		ts.ScriptTarget.Latest,
		true
	);
	const visit = (n: ts.Node): void => {
		if (
			ts.isCallExpression(n) &&
			ts.isPropertyAccessExpression(n.expression) &&
			ts.isIdentifier(n.expression.expression) &&
			n.expression.expression.text === 'Promise' &&
			COMBINATORS.has(n.expression.name.text) &&
			n.arguments[0] &&
			mapsUnbounded(n.arguments[0])
		) {
			count++;
			const { line } = sf.getLineAndCharacterOfPosition(n.getStart());
			console.error(
				`${f}:${line + 1} starts one promise per item: use inParallel(items, limit, f) from scripts/pool.ts (rule 13, I-175).`
			);
		}
		ts.forEachChild(n, visit);
	};
	visit(sf);
}
console.log(count);
