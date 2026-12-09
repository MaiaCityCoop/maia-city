// I-181 (rule 13 of I-175): no unbounded fan-out. Counts, in api and scripts, Promise.all or
// Promise.allSettled over xs.map(async ...): one promise per item, all at once, as many as the data
// holds (a thousand rows, a thousand open connections or calls). Run them in fixed-size batches, or
// one statement for the set. Must be 0.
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
		return []; // a folder this checkout does not have runs nothing
	}
};

const FANOUT = /Promise\.all(?:Settled)?\(\s*[\w.$[\]()]+\.map\(\s*async\b/;

let count = 0;
for (const f of ['api', 'scripts'].flatMap(walk)) {
	const path = f.replaceAll('\\', '/');
	if (!/\.(ts|mjs)$/.test(path) || path.endsWith('.test.ts')) continue;
	readFileSync(f, 'utf8')
		.split('\n')
		.forEach((line, i) => {
			const t = line.trim();
			if (t.startsWith('//') || t.startsWith('*') || !FANOUT.test(t)) return;
			count++;
			console.error(
				`${path}:${i + 1} starts one promise per item, all at once: run them in fixed-size batches, or one statement for the set (rule 13, I-175).`
			);
		});
}
console.log(count);
