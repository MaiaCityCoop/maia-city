// I-183 (rule 1 of I-175): a route is a door, not a room. Files in api/routes check the request and
// hand it to an op (runOp or an op module's function); the work, and every read or write of data,
// lives in the op. Counts lines in api/routes that reach the database: SQL text, a database handle
// (getAdapters, .db, .query(, tx() or an import of api/adapters). Move that line into an op. Must be 0.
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
		return []; // a checkout without routes has none to count
	}
};

const REACHES: [string, RegExp][] = [
	['SQL', /\b(?:SELECT\s+[\w*]|INSERT\s+INTO\b|UPDATE\s+\w+\s+SET\b|DELETE\s+FROM\b)/i],
	['a database handle', /\bgetAdapters\s*\(|\.db\b|\.query\s*\(|\btx\s*\(/],
	['the adapters', /from\s*['"][./]*adapters(?:\/[^'"]*)?['"]/]
];

let count = 0;
for (const f of walk('api/routes')) {
	const path = f.replaceAll('\\', '/');
	if (!path.endsWith('.ts') || path.endsWith('.test.ts')) continue;
	readFileSync(f, 'utf8')
		.split('\n')
		.forEach((line, i) => {
			const t = line.trim();
			if (t.startsWith('//') || t.startsWith('*')) return;
			for (const [what, re] of REACHES)
				if (re.test(t)) {
					count++;
					console.error(
						`${path}:${i + 1} a route reaches ${what}: move the work into an op and call it from the route (I-183).`
					);
				}
		});
}
console.log(count);
