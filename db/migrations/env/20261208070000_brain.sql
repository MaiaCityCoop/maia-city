-- I-97 Brain 1: one shared brain for every agent. Our own schema after the mnemos-mcp architecture
-- (spec brain-engine.md). Nothing here is hard-deleted by normal flows: rows are archived,
-- superseded or retired. Every row records the agent (OAuth client) and person who wrote it.

-- Long-term memories. content changes only by a correction (a new row); content_at_encoding never.
CREATE TABLE brain_memory (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	content text NOT NULL CHECK (btrim(content) <> ''),
	content_at_encoding text NOT NULL,
	-- where it was learned: its own column, never mixed into the words (fix 7)
	context text NOT NULL DEFAULT '',
	impact text NOT NULL DEFAULT '',
	impact_source text NOT NULL DEFAULT '' CHECK (impact_source IN ('', 'agent', 'person')),
	kind text NOT NULL DEFAULT 'semantic'
		CHECK (kind IN ('episodic', 'semantic', 'procedural', 'prospective')),
	domain text NOT NULL DEFAULT 'topical' CHECK (
		domain IN ('foundational', 'identity', 'recurring', 'long-arc', 'topical', 'situational')
	),
	tags jsonb NOT NULL DEFAULT '[]',
	confidence double precision NOT NULL DEFAULT 0.82,
	salience double precision NOT NULL DEFAULT 0.66,
	strength double precision NOT NULL DEFAULT 0.5,
	stability double precision NOT NULL DEFAULT 0.1,
	accessibility double precision NOT NULL DEFAULT 0.5,
	state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'dormant', 'archived')),
	-- decay may come back by recall of its id (Brain 2); corrected and forgotten never do.
	archive_reason text CHECK (archive_reason IN ('decay', 'corrected', 'forgotten')),
	archived_at timestamptz,
	standing boolean NOT NULL DEFAULT false,
	-- a lesson distilled from experience (Brain 3 writes these; capture never does)
	lesson boolean NOT NULL DEFAULT false,
	supersedes uuid REFERENCES brain_memory (id),
	superseded_by uuid REFERENCES brain_memory (id),
	project text,
	session text,
	agent text NOT NULL,
	person text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	last_accessed timestamptz NOT NULL DEFAULT now(),
	access_count int NOT NULL DEFAULT 0,
	reconsolidation_count int NOT NULL DEFAULT 0,
	words tsvector GENERATED ALWAYS AS (to_tsvector('simple', content || ' ' || impact)) STORED,
	CHECK ((state = 'archived') = (archive_reason IS NOT NULL))
);
CREATE INDEX brain_memory_state ON brain_memory (state, accessibility DESC);
CREATE INDEX brain_memory_words ON brain_memory USING gin (words);

-- Typed links between memories. Upsert by (source, target, relation).
CREATE TABLE brain_link (
	source_id uuid NOT NULL REFERENCES brain_memory (id),
	target_id uuid NOT NULL REFERENCES brain_memory (id),
	relation text NOT NULL CHECK (relation IN (
		'supports', 'elaborates', 'causes', 'distilled_into', 'part_of', 'instance_of',
		'analogous_to', 'co_activated', 'contradicts', 'temporal_before', 'temporal_after',
		'interferes_with', 'extends', 'parallels', 'synthesizes', 'grounds', 'supersedes'
	)),
	strength double precision NOT NULL DEFAULT 0.5,
	formed_at timestamptz NOT NULL DEFAULT now(),
	formed_by text NOT NULL,
	PRIMARY KEY (source_id, target_id, relation),
	CHECK (source_id <> target_id)
);
CREATE INDEX brain_link_target ON brain_link (target_id);

-- Words a memory had before they changed. Append-only.
CREATE TABLE brain_version (
	memory_id uuid NOT NULL REFERENCES brain_memory (id),
	num int NOT NULL,
	content text NOT NULL,
	impact text NOT NULL,
	reason text NOT NULL,
	agent text NOT NULL,
	person text NOT NULL,
	changed_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (memory_id, num)
);

-- The continuity note paired with each captured memory: the same object, the agent's words
-- without context. It shares its memory's fate; status says which.
CREATE TABLE brain_note (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	memory_id uuid NOT NULL UNIQUE REFERENCES brain_memory (id),
	content text NOT NULL,
	status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded', 'forgotten')),
	superseded_by uuid REFERENCES brain_note (id),
	agent text NOT NULL,
	person text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);

-- Beliefs: moved only by an explicit verdict. revisions holds every change.
CREATE TABLE brain_belief (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	content text NOT NULL CHECK (btrim(content) <> ''),
	confidence double precision NOT NULL CHECK (confidence >= 0 AND confidence <= 0.99),
	status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
	-- the memory it rests on, if any
	rests_on uuid REFERENCES brain_memory (id),
	revisions jsonb NOT NULL DEFAULT '[]',
	agent text NOT NULL,
	person text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	last_revised timestamptz NOT NULL DEFAULT now(),
	last_challenged timestamptz NOT NULL DEFAULT now()
);

-- Handoffs: exact prose, one active per (project, session), at most 8 active per project.
CREATE TABLE brain_handoff (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	seq bigserial NOT NULL,
	project text NOT NULL,
	session text NOT NULL,
	text text NOT NULL,
	status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded', 'retired')),
	agent text NOT NULL,
	person text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX brain_handoff_one ON brain_handoff (project, session) WHERE status = 'active';

-- Journal: verbatim, never touched by any pass.
CREATE TABLE brain_journal (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	seq bigserial NOT NULL,
	text text NOT NULL,
	mood text NOT NULL DEFAULT '',
	session text,
	agent text NOT NULL,
	person text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);

-- Notes between the agents and the person: verbatim; only delivery and reading mutate, once.
CREATE TABLE brain_mail (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	seq bigserial NOT NULL,
	kind text NOT NULL CHECK (kind IN ('', 'made', 'noticed', 'worried', 'disagree', 'question', 'pickup')),
	text text NOT NULL,
	author text NOT NULL CHECK (author IN ('agent', 'person')),
	in_reply_to uuid REFERENCES brain_mail (id),
	session text,
	agent text NOT NULL,
	person text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	delivered_at timestamptz,
	read_at timestamptz
);

-- The lived clock: days on which some agent did something. Decay counts only these.
CREATE TABLE brain_lived_day (day date PRIMARY KEY);

-- The once-per-session claim for reinforcing a returned memory.
CREATE TABLE brain_reinforcement (
	session text NOT NULL,
	memory_id uuid NOT NULL REFERENCES brain_memory (id),
	at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (session, memory_id)
);

-- Maintenance cycles: the decay window starts at the last one.
CREATE TABLE brain_cycle (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	at timestamptz NOT NULL DEFAULT now(),
	stats jsonb NOT NULL DEFAULT '{}'
);
