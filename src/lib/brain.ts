// I-102: what the Brain view reads, and the little it works out itself. The view only reads
// (brain.summary, brain.list, brain.get); every write reaches the brain through MCP (G-5).
// Shapes: the I-102 proposal for Brain 1's contract (brain-view-shapes.md).

export const BRAIN_OPS = ['brain.summary', 'brain.list', 'brain.get'] as const;

export const KINDS = ['memories', 'beliefs', 'journal', 'notes', 'handoffs'] as const;
export type Kind = (typeof KINDS)[number];
export const FILTERS = ['all', 'standing', 'lessons', 'dormant'] as const;
export type Filter = (typeof FILTERS)[number];
export const SORTS = ['newest', 'strongest', 'connected', 'recalled'] as const;
export type Sort = (typeof SORTS)[number];

export type Summary = {
	memories: { active: number; dormant: number; archived: number; standing: number };
	links: number;
	beliefs: number;
	journal: number;
	notes: { total: number; waiting: number };
	handoffs: number;
	newest_at: string | null;
	last_cycle_at: string | null;
};

export type Memory = {
	id: string;
	words: string;
	kind: 'experience' | 'lesson';
	domain: string;
	state: 'active' | 'dormant' | 'archived';
	standing: boolean;
	strength: number;
	stability: number;
	accessibility: number;
	links: number;
	recalls: number;
	author_agent: string | null;
	author_person: string | null;
	created_at: string;
};
export type Belief = {
	id: string;
	statement: string;
	confidence: number;
	rests_on: { id: string; words: string } | null;
	revisions: number;
	revised_at: string;
};
export type Journal = {
	id: string;
	text: string;
	mood: string | null;
	author_agent: string;
	at: string;
};
export type Note = {
	id: string;
	text: string;
	kind: string;
	from: 'agent' | 'person';
	author_agent: string | null;
	author_person: string | null;
	reply_to: string | null;
	status: string;
	at: string;
};
export type Handoff = {
	id: string;
	text: string;
	project: string;
	session: string;
	author_agent: string;
	status: string;
	at: string;
};
export type Item = Memory | Belief | Journal | Note | Handoff;
export type Page = { kind: Kind; items: Item[]; next: string | null };

export type MemoryDetail = Memory & {
	words_at_encoding: string;
	impact: string | null;
	tags: string[];
	project: string;
	link_list: {
		id: string;
		words: string;
		relation: string;
		weight: number;
		direction: 'out' | 'in';
		formed_at: string;
	}[];
	beliefs: { id: string; statement: string; confidence: number }[];
	versions: { at: string; words: string; author_agent: string }[];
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
export function readings(m: Memory): [string, string][] {
	return [
		['strength', pct(m.strength)],
		['stability', pct(m.stability)],
		['reach', pct(m.accessibility)],
		['links', String(m.links)],
		['recalled', String(m.recalls)]
	];
}

/** Agent notes nobody has answered yet: they wait on a person. */
export function waiting(notes: Note[]): Set<string> {
	const answered = new Set(notes.map((n) => n.reply_to));
	return new Set(notes.filter((n) => n.from === 'agent' && !answered.has(n.id)).map((n) => n.id));
}

/** Notes: what waits on a person first, then the rest, newest first. */
export function waitingFirst(notes: Note[]): Note[] {
	const w = waiting(notes);
	const newest = (a: Note, b: Note) => b.at.localeCompare(a.at);
	return [...notes].sort((a, b) => Number(w.has(b.id)) - Number(w.has(a.id)) || newest(a, b));
}

/** The input brain.list takes for a kind; filter and sort only for memories. */
export function listInput(kind: Kind, filter: Filter, sort: Sort, before: string | null) {
	return {
		kind,
		...(kind === 'memories' ? { filter, sort } : {}),
		...(before ? { before } : {})
	};
}

/** ?k=<kind> and ?m=<memory id> keep the open tab and memory in the URL. */
export function readBrainRoute(search: string): { kind: Kind; memory: string | null } {
	const p = new URLSearchParams(search);
	const k = p.get('k') as Kind | null;
	return { kind: k && KINDS.includes(k) ? k : 'memories', memory: p.get('m') };
}
