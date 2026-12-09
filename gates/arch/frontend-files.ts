// I-184: the one walk over the frontend for I-175's seventh slice (rules 29, 34, 36 to 39). Every
// measure in that slice reads the same files the same way: src, without built assets, comments kept
// so a line number is the file's own. Not a gate by itself.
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
		return []; // a checkout without src has no frontend to measure
	}
};

export type Source = { path: string; text: string; lineOf: (offset: number) => number };

/** The frontend's sources: .svelte, .css and .ts under src (tests and src/lib/assets aside). */
export const frontend = (exts = /\.(svelte|css|ts)$/): Source[] =>
	walk('src')
		.map((f) => f.replaceAll('\\', '/'))
		.filter((p) => exts.test(p) && !p.endsWith('.test.ts') && !p.startsWith('src/lib/assets/'))
		.map((path) => {
			const text = readFileSync(path, 'utf8');
			const starts = [0];
			for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
			const lineOf = (offset: number) => {
				let lo = 0;
				let hi = starts.length - 1;
				while (lo < hi) {
					const mid = (lo + hi + 1) >> 1;
					if (starts[mid]! <= offset) lo = mid;
					else hi = mid - 1;
				}
				return lo + 1;
			};
			return { path, text, lineOf };
		});

/** Prints the count on stdout (the judge reads it) after each finding went to stderr. */
export const report = (findings: string[], rule: string) => {
	for (const f of findings) console.error(`${f} (${rule}, I-175).`);
	console.log(findings.length);
};
