// I-97 The brain's row types: the columns of db/migrations/env/20261208070000_brain.sql as the ops
// read them. The contract for later brains is side-session-notes brain-contract.md.

/** One row of brain_memory (the words tsvector is left out). */
export type Memory = {
	id: string;
	content: string;
	context: string;
	impact: string;
	kind: string;
	domain: string;
	tags: string[];
	confidence: number;
	salience: number;
	strength: number;
	stability: number;
	accessibility: number;
	state: string;
	/** decay, corrected, forgotten (never back) or let_go (no longer true; kept, read by id). */
	archive_reason: string | null;
	standing: boolean;
	superseded_by: string | null;
	project: string | null;
	agent: string;
	person: string;
	created_at: string;
	reconsolidation_count: number;
	access_count: number;
	last_accessed: string;
	content_at_encoding: string;
	impact_source: string;
	supersedes: string | null;
	archived_at: string | null;
	lesson: boolean;
	session: string | null;
};

export type Link = {
	source_id: string;
	target_id: string;
	relation: Relation;
	strength: number;
	formed_at: string;
	formed_by: string;
};

export const RELATIONS = [
	'supports',
	'elaborates',
	'causes',
	'distilled_into',
	'part_of',
	'instance_of',
	'analogous_to',
	'co_activated',
	'contradicts',
	'temporal_before',
	'temporal_after',
	'interferes_with',
	'extends',
	'parallels',
	'synthesizes',
	'grounds',
	'supersedes'
] as const;
export type Relation = (typeof RELATIONS)[number];

/** Fix 1 of spec section 14: every relation has its own weight for spreading activation. */
export const RELATION_WEIGHT: Record<Relation, number> = {
	supports: 1,
	elaborates: 1,
	causes: 0.9,
	distilled_into: 0.9,
	part_of: 0.9,
	instance_of: 0.9,
	extends: 0.9,
	grounds: 0.9,
	analogous_to: 0.8,
	parallels: 0.8,
	synthesizes: 0.8,
	co_activated: 0.6,
	contradicts: 0.5,
	supersedes: 0.5,
	temporal_before: 0.4,
	temporal_after: 0.4,
	interferes_with: 0.3
};

export type Note = {
	id: string;
	memory_id: string;
	content: string;
	status: 'active' | 'superseded' | 'forgotten';
	superseded_by: string | null;
	agent: string;
	person: string;
	created_at: string;
};

export type Belief = {
	id: string;
	content: string;
	confidence: number;
	status: 'active' | 'retired';
	rests_on: string | null;
	superseded_by: string | null;
	revisions: {
		at: string;
		from: number;
		to: number;
		verdict: 'hold' | 'retire' | 'corrected';
		reason: string;
		agent: string;
		person: string;
	}[];
	agent: string;
	person: string;
	created_at: string;
	last_revised: string;
	last_challenged: string;
};

export type Handoff = {
	id: string;
	seq: number;
	project: string;
	session: string;
	text: string;
	status: 'active' | 'superseded' | 'retired' | 'removed';
	agent: string;
	person: string;
	created_at: string;
};

export type Journal = {
	id: string;
	seq: number;
	text: string;
	mood: string;
	session: string | null;
	agent: string;
	person: string;
	created_at: string;
};

export type Mail = {
	id: string;
	seq: number;
	kind: '' | 'made' | 'noticed' | 'worried' | 'disagree' | 'question' | 'pickup';
	text: string;
	author: 'agent' | 'person';
	in_reply_to: string | null;
	session: string | null;
	agent: string;
	person: string;
	created_at: string;
	delivered_at: string | null;
	read_at: string | null;
};
