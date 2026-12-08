// I-102: what the Brain view reads, and the little it works out itself. The view only reads
// (brain.summary, brain.list, brain.get); every write reaches the brain through MCP (G-5).
// Shapes: Brain 1's contract (brain-contract.md); field names are the tables' own.

export const BRAIN_OPS = ['brain.summary', 'brain.list', 'brain.get'] as const;

export const KINDS = ['memories', 'beliefs', 'journal', 'notes', 'handoffs'] as const;
export type Kind = (typeof KINDS)[number];
export const FILTERS = ['all', 'standing', 'lessons', 'dormant'] as const;
export type Filter = (typeof FILTERS)[number];
export const SORTS = ['newest', 'strongest', 'connected', 'recalled'] as const;
export type Sort = (typeof SORTS)[number];

export type Summary = {
	memories: {
		active: number;
		dormant: number;
		archived: number;
		standing: number;
		lessons: number;
	};
	links: number;
	beliefs: number;
	journal: number;
	notes: { total: number; waiting: number };
	handoffs: number;
	newest_at: string | null;
	last_cycle_at: string | null;
};

/** Every row records the agent (OAuth client, '' when a person wrote it) and the person. */
type Authored = { id: string; agent: string; person: string; created_at: string };
export type Memory = Authored & {
	content: string;
	impact: string;
	kind: string;
	domain: string;
	state: 'active' | 'dormant' | 'archived';
	standing: boolean;
	lesson: boolean;
	project: string | null;
	access_count: number;
	strength: number;
	stability: number;
	accessibility: number;
	links: number;
};
export type Belief = Authored & {
	content: string;
	confidence: number;
	rests_on: { id: string; content: string } | null;
	revisions: number;
	last_revised: string | null;
};
export type Journal = Authored & { text: string; mood: string };
export type Note = Authored & {
	text: string;
	kind: string;
	author: 'agent' | 'person';
	in_reply_to: string | null;
	waiting: boolean;
};
export type Handoff = Authored & { text: string; project: string; session: string; status: string };
export type Item = Memory | Belief | Journal | Note | Handoff;
export type Page = { kind: Kind; items: Item[]; next: string | null };

/** Brain 1's brain.get: the memory whole, its ties, the beliefs resting on it, its versions. */
export type MemoryDetail = Omit<Memory, 'links'> & {
	content_at_encoding: string;
	link_list: {
		id: string;
		words: string;
		relation: string;
		weight: number;
		direction: 'out' | 'in';
		formed_at: string;
	}[];
	beliefs: { id: string; statement: string; confidence: number }[];
	versions: { at: string; words: string; impact: string; author_agent: string }[];
};

/** The count each kind's chip shows: memories that are not archived, notes in all. */
export function kindCount(s: Summary | null, kind: Kind): number {
	if (!s) return 0;
	if (kind === 'memories') return s.memories.active + s.memories.dormant;
	if (kind === 'notes') return s.notes.total;
	return s[kind];
}

/** A 0..1 reading as a whole percent. */
export const pct = (x: number) => `${Math.round(Math.max(0, Math.min(1, x)) * 100)}%`;

/** The five measurements the detail shows in mono, in a fixed order. */
export function readings(m: Omit<Memory, 'links'>, links: number): [string, string][] {
	return [
		['strength', pct(m.strength)],
		['stability', pct(m.stability)],
		['reach', pct(m.accessibility)],
		['links', String(links)],
		['recalled', String(m.access_count)]
	];
}

/** Who wrote a row: the agent, or the person when they wrote it themselves. */
export const by = (r: Authored) => r.agent || r.person;

/** Notes: what waits on a person first (an agent's note nobody answered), then newest first. */
export function waitingFirst(notes: Note[]): Note[] {
	return [...notes].sort(
		(a, b) => Number(b.waiting) - Number(a.waiting) || b.created_at.localeCompare(a.created_at)
	);
}

/** The input brain.list takes for a kind; filter and sort only for memories. */
export function listInput(kind: Kind, filter: Filter, sort: Sort, cursor: string | null) {
	return {
		kind,
		...(kind === 'memories' ? { filter, sort } : {}),
		...(cursor ? { cursor } : {})
	};
}

/** ?k=<kind> and ?m=<memory id> keep the open tab and memory in the URL. */
export function readBrainRoute(search: string): { kind: Kind; memory: string | null } {
	const p = new URLSearchParams(search);
	const k = p.get('k') as Kind | null;
	return { kind: k && KINDS.includes(k) ? k : 'memories', memory: p.get('m') };
}
