// I-97 The brain's laws: pure functions, no database, no clock of their own. Numbers follow the
// mnemos-mcp engine (spec brain-engine.md sections 2-4), with the section 14 fixes noted inline.

const HOUR = 3_600_000;
const day = (t: Date) => t.toISOString().slice(0, 10);
const midnight = (d: string) => new Date(`${d}T00:00:00Z`).getTime();
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const round4 = (x: number) => Math.round(x * 10_000) / 10_000;

/**
 * The lived clock: hours pass only on days some agent did something. L(t) is 24 per lived day
 * strictly before t's date plus the hours into t's date when that date is lived; the elapsed
 * lived time is max(0, L(end) - L(start)).
 */
export function livedHours(start: Date, end: Date, lived: Set<string>): number {
	const at = (t: Date) => {
		const d = day(t);
		let before = 0;
		for (const l of lived) if (l < d) before++;
		const into = lived.has(d) ? (t.getTime() - midnight(d)) / HOUR : 0;
		return 24 * before + into;
	};
	return Math.max(0, at(end) - at(start));
}

export const DECAY = {
	rate: 0.01,
	stabilityFactor: 3,
	dormant: 0.05,
	archive: 0.01,
	recentHours: 72,
	recentFloor: 0.4,
	foundationalFloor: 0.5,
	growthLinks: 3,
	growthRate: 0.002,
	growthCap: 0.005
} as const;

export type Dynamics = {
	accessibility: number;
	strength: number;
	stability: number;
	state: string;
	domain: string;
};

/**
 * One decay cycle for one memory. ageH: lived hours since it was last accessed; windowH: lived
 * hours since the last cycle (Infinity when none ran), so repeated cycles never compound; links:
 * its links in both directions (fix 2: recall walks both, so decay counts both).
 */
export function decayStep(
	m: Dynamics,
	{ ageH, windowH, links }: { ageH: number; windowH: number; links: number }
): Dynamics {
	const h = Math.min(ageH, windowH);
	let eff = DECAY.rate * Math.exp(-DECAY.stabilityFactor * m.stability);
	if (links > 0) eff *= 1 - 0.5 * Math.min(1, 0.2 + 0.2 * Math.log(1 + links));
	let stability = m.stability;
	// Fix 3: stability grows per lived day for well-linked memories, not once per cycle.
	if (links >= DECAY.growthLinks) {
		const perDay = Math.min(DECAY.growthCap, DECAY.growthRate * Math.log(1 + links));
		stability = round4(Math.min(1, stability + (perDay * h) / 24));
	}
	let accessibility = clamp01(m.accessibility * Math.exp(-eff * h));
	let strength = Math.max(0, m.strength * Math.exp(-0.1 * eff * h));
	if (m.state !== 'dormant') {
		// Fix 8: the floor keys on the domain column, not on a tag capture never writes.
		if (m.domain === 'foundational') {
			accessibility = Math.max(accessibility, DECAY.foundationalFloor);
			strength = Math.max(strength, DECAY.foundationalFloor);
		}
		if (ageH < DECAY.recentHours) accessibility = Math.max(accessibility, DECAY.recentFloor);
	}
	accessibility = round4(accessibility);
	strength = round4(strength);
	let state = m.state;
	if (accessibility < DECAY.archive) state = 'archived';
	else if (accessibility < DECAY.dormant && state === 'active') state = 'dormant';
	return { ...m, accessibility, strength, stability, state };
}

export type Returned = {
	strength: number;
	stability: number;
	accessibility: number;
	reconsolidation_count: number;
};

/** A memory shown to a reader comes back stronger: once per session (the caller claims that). */
export function reconsolidate<M extends Returned>(m: M, links: number): M {
	const r = m.reconsolidation_count + 1;
	const delta = Math.min(0.03, 0.01 * (1 + Math.log(1 + r) * 0.5));
	const bonus = Math.min(0.01, 0.002 * links);
	return {
		...m,
		reconsolidation_count: r,
		strength: Math.min(1, m.strength + 0.05),
		stability: Math.min(1, m.stability + delta + bonus),
		accessibility: Math.min(1, Math.max(m.accessibility, 0.8))
	};
}

/** A young brain encodes stronger (spec 3.3). */
export const initialDynamics = (activeMemories: number) =>
	activeMemories < 50
		? { strength: 0.7, stability: 0.3, accessibility: 0.5 }
		: { strength: 0.5, stability: 0.1, accessibility: 0.5 };

/** Importance to (confidence, salience): a number 0..1, a word, or the domain's default. */
export function importance(
	value: number | string | undefined,
	domain: string
): { confidence: number; salience: number } {
	if (typeof value === 'number') {
		const n = clamp01(value);
		return {
			confidence: Math.min(0.95, Math.max(0.55, 0.55 + 0.4 * n)),
			salience: Math.min(0.9, Math.max(0.35, 0.35 + 0.55 * n))
		};
	}
	if (value === 'low' || value === 'minor') return { confidence: 0.72, salience: 0.45 };
	if (value === 'high' || value === 'important' || value === 'critical')
		return { confidence: 0.92, salience: 0.82 };
	if (domain === 'foundational' || domain === 'identity') return { confidence: 0.9, salience: 0.8 };
	if (domain === 'recurring' || domain === 'long-arc') return { confidence: 0.86, salience: 0.72 };
	return { confidence: 0.82, salience: 0.66 };
}

// Fix 5: markers match whole words or phrases, so "met" no longer matches "method".
const has = (text: string, markers: string[]) =>
	markers.some((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/-/g, '\\-')}($|[^a-z0-9])`).test(text));

const KINDS: [string, string[]][] = [
	['procedural', ['how to', 'process', 'workflow', 'steps', 'procedure']],
	['prospective', ['todo', 'remember to', 'next time', 'follow up', 'should do']],
	['episodic', ['decided', 'built', 'debugged', 'met', 'changed', 'fixed']]
];
const DOMAINS: [string, string[]][] = [
	['identity', ['identity', 'who i am', 'who you are', 'selfhood']],
	['foundational', ['always', 'preference', 'prefers', 'principle', 'boundary']],
	['recurring', ['again', 'recurring', 'pattern', 'usually', 'often']],
	['long-arc', ['roadmap', 'long term', 'long-term', 'arc', 'future']],
	['situational', ['current', 'today', 'now', 'temporary', 'session']]
];

/** Kind and domain by marker words; the first hit wins. */
export function classify(text: string): { kind: string; domain: string } {
	const t = text.toLowerCase();
	return {
		kind: KINDS.find(([, w]) => has(t, w))?.[0] ?? 'semantic',
		domain: DOMAINS.find(([, w]) => has(t, w))?.[0] ?? 'topical'
	};
}

// Our own short list of words too common to search by.
const COMMON = new Set(
	(
		'the and for are but not you all any can had her was one our out has his how its may new ' +
		'now old see two way who did get let say she too use that with have this will your from ' +
		'they been were what when where which their there them then than into more some such ' +
		'only also very just over after about would could should these those other being'
	).split(' ')
);

/** Search words: runs of letters and digits, at least 3 long, not common, unique, in order. */
export function searchWords(query: string): string[] {
	const all = [
		...new Set((query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 3))
	];
	const rare = all.filter((w) => !COMMON.has(w));
	return rare.length ? rare : all;
}
