// I-181 (rule 12 of I-175): a mutation that writes more than once writes in one transaction, so a
// failure halfway leaves nothing half done. Counts, in api/ops, mutation ops whose run sends two or
// more writes (INSERT, UPDATE, DELETE) through ctx.db.query directly instead of inside tx(ctx, async
// (q) => ...) (api/ops/brain-store.ts). Each op counts once. Ratchet: 4 on 2026-12-09 (brain.believe, todo.remove,
// gate.define, release.sign), only falls.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'api/ops';
let files: string[] = [];
try {
	files = readdirSync(DIR).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
} catch {
	files = []; // a checkout without api/ops has no mutations
}

/** The text from an opening brace to its matching close. */
const block = (src: string, open: number) => {
	let depth = 0;
	for (let i = open; i < src.length; i++) {
		if (src[i] === '{') depth++;
		else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
	}
	return src.slice(open);
};

const WRITE =
	/ctx\.db\.query\s*(?:<[^>]*>)?\(\s*[`'"]\s*(?:WITH\b[\s\S]*?\)\s*)?(INSERT|UPDATE|DELETE)\b/gi;

let count = 0;
for (const file of files) {
	const path = join(DIR, file).replaceAll('\\', '/');
	const src = readFileSync(path, 'utf8');
	for (const m of src.matchAll(/defineOp\(\s*\{/g)) {
		const op = block(src, (m.index ?? 0) + m[0].length - 1);
		if (!/kind:\s*'mutation'/.test(op)) continue;
		const run = op.indexOf('run:');
		if (run < 0) continue;
		const body = op.slice(run);
		const writes = [...body.matchAll(WRITE)].length;
		if (writes < 2) continue;
		const name = /name:\s*'([^']+)'/.exec(op)?.[1] ?? '?';
		count++;
		console.error(
			`${path}:${src.slice(0, m.index).split('\n').length} ${name} writes ${writes} times outside a transaction: put the writes in tx(ctx, async (q) => ...) (rule 12, I-175).`
		);
	}
}
console.log(count);
