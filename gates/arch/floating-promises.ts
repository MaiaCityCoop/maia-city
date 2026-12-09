// I-180 (rule 25 of I-175): no promise is left floating, so no failure goes unseen. Type-checks api
// and scripts with their own tsconfig and counts expression statements whose value is a promise that
// is neither awaited, returned, voided (void p, saying on purpose), nor handled (.catch(...),
// .then(ok, onRejected)). Await it, return it, handle its rejection, or mark it void with a reason.
// Must be 0.
import { relative } from 'node:path';
import ts from 'typescript';

const isPromise = (t: ts.Type): boolean =>
	t.isUnion() ? t.types.some(isPromise) : !!t.getProperty('then') && !!t.getProperty('catch');

/** A call that handles its own rejection: x.catch(f) or x.then(ok, onRejected). */
const handled = (e: ts.Expression) =>
	ts.isCallExpression(e) &&
	ts.isPropertyAccessExpression(e.expression) &&
	(e.expression.name.text === 'catch' ||
		(e.expression.name.text === 'then' && e.arguments.length >= 2));

let count = 0;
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
		const visit = (n: ts.Node): void => {
			if (ts.isExpressionStatement(n)) {
				const e = n.expression;
				const call = ts.isCallExpression(e) || ts.isPropertyAccessExpression(e);
				if (call && !handled(e) && isPromise(checker.getTypeAtLocation(e))) {
					count++;
					const { line } = sf.getLineAndCharacterOfPosition(n.getStart());
					console.error(
						`${path}:${line + 1} leaves a promise floating: await it, return it, handle its rejection, or write void with a reason (rule 25, I-175).`
					);
				}
			}
			ts.forEachChild(n, visit);
		};
		visit(sf);
	}
}
console.log(count);
