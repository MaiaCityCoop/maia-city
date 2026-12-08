// I-101 The brain's consolidation laws: pure functions, no database, no model, no clock of their
// own. After mnemos-mcp sections 7.2 (connection discovery without a model) and 7.4 (lessons).
import { searchWords } from './laws';

export const UPKEEP = {
	shallowEveryH: 4,
	/** Deep is nightly; 20 hours leaves room for a schedule that drifts. */
	deepEveryH: 20,
	/** brain.checks calls upkeep overdue after two missed shallow cycles. */
	overdueH: 8,
	teachBelow: 0.15,
	teachAfterLivedH: 24,
	minOverlap: 0.3,
	/** At capture the source links on less overlap (encoding, spec 3.4). */
	captureOverlap: 0.2,
	/** Meaning links: the best passage cosine between two memories (spec 7.2). */
	meaningFloor: 0.7,
	minShared: 2,
	newLinksPerMemory: 5,
	maxLinks: 10,
	candidates: 10,
	shallow: { link: 50, teach: 200 },
	deep: { link: 400, teach: 2000 }
} as const;

export type Depth = 'shallow' | 'deep';

/** What is due, from the last cycle of each depth (null when none ran). Deep includes shallow. */
export function due(lastShallow: Date | null, lastDeep: Date | null, now: Date): Depth | null {
	const hours = (t: Date | null) => (t ? (now.getTime() - t.getTime()) / 3_600_000 : Infinity);
	if (hours(lastDeep) >= UPKEEP.deepEveryH) return 'deep';
	const last = Math.min(hours(lastShallow), hours(lastDeep));
	return last >= UPKEEP.shallowEveryH ? 'shallow' : null;
}

/** The distinctive words of a text: search words of 4 or more letters, the first 8. */
export const distinctive = (text: string) =>
	searchWords(text)
		.filter((w) => w.length >= 4)
		.slice(0, 8);

/** Shared distinctive words and the overlap coefficient |A and B| / min(|A|, |B|). */
export function overlap(a: string, b: string): { shared: number; coefficient: number } {
	const A = new Set(searchWords(a).filter((w) => w.length >= 4));
	const B = new Set(searchWords(b).filter((w) => w.length >= 4));
	let shared = 0;
	for (const w of A) if (B.has(w)) shared++;
	const smaller = Math.min(A.size, B.size);
	return { shared, coefficient: smaller ? shared / smaller : 0 };
}

/** May two memories be linked by word overlap alone: two shared words and enough overlap. */
export const linkable = (a: string, b: string, min: number = UPKEEP.minOverlap) => {
	const o = overlap(a, b);
	return o.shared >= UPKEEP.minShared && o.coefficient >= min;
};

/** co_activated strength from shared tags (spec 3.4): 0.3, rising 0.1 per shared tag, at most 0.8. */
export const linkStrength = (a: string[], b: string[]) => {
	const shared = a.filter((t) => b.includes(t)).length;
	return Math.min(0.8, 0.3 + 0.1 * shared);
};

// Our own short list of impacts that say nothing: never a lesson.
const EMPTY_IMPACTS = new Set([
	'none',
	'n/a',
	'nothing',
	'nothing yet',
	'no impact',
	'unknown',
	'tbd',
	'todo',
	'not sure',
	'see above'
]);

/** Whitespace collapsed, ends trimmed, one trailing full stop or exclamation mark dropped. */
const plain = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/[.!]$/, '');

/**
 * Is this impact a written lesson: the agent's own words, at least 10 characters, not a filler
 * phrase, and not the memory's own words over again.
 */
export function writtenLesson(m: { content: string; impact: string; impact_source: string }) {
	const impact = plain(m.impact);
	if (m.impact_source !== 'agent' || impact.length < 10) return false;
	if (EMPTY_IMPACTS.has(impact.toLowerCase())) return false;
	return !plain(m.content).startsWith(impact);
}

/** The same lesson: identical words, ignoring whitespace and a trailing full stop; case counts. */
export const sameLesson = (a: string, b: string) => plain(a) === plain(b);
