// I-98 Brain 2: the passages a memory is embedded as (spec brain-engine.md section 6). Part 0 is
// the whole text collapsed and cut at a space to 700 chars; then sentence windows of at most 300
// chars overlapping by one sentence; a lesson (the impact) is its own passage, part 1000. A
// passage carries the hash of the words it was cut from (the memory's content, or its impact for
// the lesson): SQL computes the same hash (SOURCE_HASH_SQL), so a vector of old words is never used.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export const PASSAGE = { whole: 700, window: 300, max: 160, lesson: 1000 } as const;

export type Passage = { part: number; text: string; hash: string };

export const textHash = (text: string) => bytesToHex(sha256(utf8ToBytes(text))).slice(0, 16);
/** textHash in SQL, of the column or expression x. */
export const SOURCE_HASH_SQL = (x: string) =>
	`left(encode(sha256(convert_to(${x}, 'UTF8')), 'hex'), 16)`;

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Cuts at the last space at or before n chars (or at n when there is none). */
function cut(s: string, n: number): string {
	if (s.length <= n) return s;
	const at = s.lastIndexOf(' ', n);
	return (at > 0 ? s.slice(0, at) : s.slice(0, n)).trim();
}

const NOT_AN_END = /(?:\b(?:e\.g|i\.e|etc|vs|cf)\.|(?:^|\s)\d+\.)$/i;

/** Sentences: an end mark (. ! ? or ellipsis, with closers) before whitespace, or a newline. */
export function sentences(text: string): string[] {
	const out: string[] = [];
	for (const line of text.split(/\n+/)) {
		let start = 0;
		for (const m of line.matchAll(/[.!?…]+["')\]”’]*(?=\s)/g)) {
			const end = m.index + m[0].length;
			if (NOT_AN_END.test(line.slice(start, end))) continue;
			out.push(line.slice(start, end));
			start = end;
		}
		out.push(line.slice(start));
	}
	return out.map(collapse).filter(Boolean).flatMap(split);
}

/** A sentence over the window splits at spaces into near-equal pieces. */
function split(s: string): string[] {
	if (s.length <= PASSAGE.window) return [s];
	const pieces = Math.ceil(s.length / PASSAGE.window);
	const out: string[] = [];
	let rest = s;
	for (let i = pieces; i > 1; i--) {
		const head = cut(rest, Math.min(PASSAGE.window, Math.ceil(rest.length / i)));
		out.push(head);
		rest = rest.slice(head.length).trim();
	}
	return [...out, rest].filter(Boolean);
}

/**
 * Windows of whole sentences up to 300 chars. The next window starts with the previous one's last
 * sentence only when that sentence fits beside the one after it; otherwise it would stand alone,
 * repeating words already embedded (I-111, B15).
 */
function windows(ss: string[]): string[] {
	const out: string[] = [];
	let i = 0;
	while (i < ss.length) {
		let j = i;
		let text = ss[i];
		while (j + 1 < ss.length && text.length + 1 + ss[j + 1].length <= PASSAGE.window)
			text += ' ' + ss[++j];
		out.push(text);
		if (j + 1 >= ss.length) break;
		const overlaps = j > i && ss[j].length + 1 + ss[j + 1].length <= PASSAGE.window;
		i = overlaps ? j : j + 1;
	}
	return out;
}

/** The passages of a memory's words, and of its lesson when it has one. */
export function passages(content: string, lesson = ''): Passage[] {
	const whole = cut(collapse(content), PASSAGE.whole);
	const ss = sentences(content);
	const texts = [whole, ...(ss.length > 1 || ss[0] !== whole ? windows(ss) : [])];
	const parts: Passage[] = [...new Set(texts)]
		.filter(Boolean)
		.slice(0, PASSAGE.max)
		.map((text, part) => ({ part, text, hash: textHash(content) }));
	const l = cut(collapse(lesson), PASSAGE.whole);
	if (l) parts.push({ part: PASSAGE.lesson, text: l, hash: textHash(lesson) });
	return parts;
}
