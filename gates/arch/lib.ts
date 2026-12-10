// I-311 (slice I-330): the one way a measure in gates/arch reads the repository. Files are listed
// once, from what git tracks (the gates workspace also holds sources written from live, which no
// measure counts), each file is read once, and a measure prints its findings and count through
// report(). Not a gate by itself. A throwaway tree outside git (a measure's own test) is walked.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';

const isFile = (path: string) => {
	try {
		return statSync(path).isFile();
	} catch {
		return false; // listed but not in this checkout (deleted, sparse)
	}
};

/** Every file under dir, for a tree git does not hold. */
const walk = (dir: string): string[] =>
	readdirSync(dir).flatMap((f) => {
		if (f === 'node_modules' || f === '.git') return [];
		const p = dir === '.' ? f : `${dir}/${f}`;
		return statSync(p).isDirectory() ? walk(p) : [p];
	});

const list = (): string[] => {
	try {
		return execFileSync('git', ['ls-files', '-z'], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
			maxBuffer: 64 * 1024 * 1024
		})
			.split('\0')
			.filter((f) => f && isFile(f));
	} catch {
		return walk('.'); // not a git work tree: a measure's test planted these files
	}
};

let all: string[] | undefined;
/** Every file git tracks that this checkout has, in git's order. */
export const tracked = () => (all ??= list());

/** Below a root, a folder or file whose name starts with a dot, or node_modules, is not read. */
const under = (path: string, root: string) =>
	path === root ||
	(path.startsWith(`${root}/`) &&
		!path
			.slice(root.length + 1)
			.split('/')
			.some((p) => p.startsWith('.') || p === 'node_modules'));

/** The tracked files in these folders (or these files themselves). */
export const files = (...roots: string[]) =>
	tracked().filter((f) => roots.some((r) => under(f, r)));

const texts = new Map<string, string>();
/** A file's text, read once; '' when this checkout does not have it. */
export const text = (path: string) => {
	let t = texts.get(path);
	if (t === undefined) {
		try {
			t = readFileSync(path, 'utf8');
		} catch {
			t = '';
		}
		texts.set(path, t);
	}
	return t;
};

/** The text with its comments blanked, so only code is matched and offsets keep their line. */
export const code = (src: string) =>
	src
		.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
		.replace(/(^|\s)\/\/.*$/gm, '$1');

/** The 1-based line an offset of the text sits on. */
export const lineOf = (src: string) => {
	const starts = [0];
	for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
	return (offset: number) => {
		let lo = 0;
		let hi = starts.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if (starts[mid]! <= offset) lo = mid;
			else hi = mid - 1;
		}
		return lo + 1;
	};
};

/** Prints each finding on stderr and the count on stdout (the judge reads it). */
export const report = (findings: readonly string[]) => {
	for (const f of findings) console.error(f);
	console.log(findings.length);
};
