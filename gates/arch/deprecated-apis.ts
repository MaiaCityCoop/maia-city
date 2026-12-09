// I-185 (rule 46 of I-175): no deprecated API. Type-checks api and scripts with their own tsconfig
// and counts uses of a symbol or call signature whose declaration carries @deprecated (Node, Bun,
// TypeScript's lib, zod, Hono or our own code): what a library has marked for removal is what
// breaks on its next major. Use the replacement its @deprecated note names. Must be 0.
import { relative } from 'node:path';
import ts from 'typescript';

const deprecated = (s: ts.Symbol | ts.Signature | undefined) =>
	!!s?.getJsDocTags().some((t) => t.name === 'deprecated');

/** True when the identifier is the name a declaration gives (an import, a parameter), not a use. */
const names = (n: ts.Identifier) =>
	!!n.parent && 'name' in n.parent && (n.parent as { name?: ts.Node }).name === n;

const seen = new Set<string>(); // api files are in both projects, and a call is both a symbol and a signature
for (const project of ['api/tsconfig.json', 'scripts/tsconfig.json']) {
	const parsed = ts.getParsedCommandLineOfConfigFile(
		project,
		{},
		{ ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined }
	);
	if (!parsed) continue; // a checkout without this project has nothing of it to check
	const program = ts.createProgram(parsed.fileNames, parsed.options);
	const checker = program.getTypeChecker();
	for (const sf of program.getSourceFiles()) {
		const path = relative(process.cwd(), sf.fileName).replaceAll('\\', '/');
		if (sf.isDeclarationFile || !/^(api|scripts)\//.test(path) || path.endsWith('.test.ts'))
			continue;
		const report = (n: ts.Node, what: string) => {
			const { line } = sf.getLineAndCharacterOfPosition(n.getStart());
			if (seen.has(`${path}:${line}`)) return;
			seen.add(`${path}:${line}`);
			console.error(
				`${path}:${line + 1} uses ${what}, which is marked @deprecated: use the replacement its note names (rule 46, I-175).`
			);
		};
		const visit = (n: ts.Node): void => {
			if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
				const sig = checker.getResolvedSignature(n);
				const callee = n.expression.getText(sf);
				if (deprecated(sig)) report(n, `this signature of ${callee}`);
			} else if (ts.isIdentifier(n) && !names(n)) {
				let sym = checker.getSymbolAtLocation(n);
				if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
				if (deprecated(sym)) report(n, n.text);
			}
			ts.forEachChild(n, visit);
		};
		visit(sf);
	}
}
console.log(seen.size);
