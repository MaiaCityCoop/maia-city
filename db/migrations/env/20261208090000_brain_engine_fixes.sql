-- I-111: brain engine bugs found by the mnemos comparison (compare-engine.md).

-- B5: Postgres's parser keeps a path, file name or domain as one token (api/brain/rank.ts,
-- maia.city), while a query is split into words. Split them here too: slash, dot, underscore,
-- at sign, colon and backslash separate words, as mnemos's FTS5 tokenizer does.
DROP INDEX IF EXISTS brain_memory_words;
ALTER TABLE brain_memory DROP COLUMN words;
ALTER TABLE brain_memory ADD COLUMN words tsvector GENERATED ALWAYS AS (
	to_tsvector('simple', regexp_replace(content || ' ' || impact, '[/._@:\\]+', ' ', 'g'))
) STORED;
CREATE INDEX brain_memory_words ON brain_memory USING gin (words);

-- B8: what an agent says when it reflects is kept verbatim, whatever the verdict.
CREATE TABLE brain_reflection (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	target_id uuid NOT NULL,
	verdict text NOT NULL,
	text text NOT NULL,
	session text,
	agent text NOT NULL,
	person text NOT NULL,
	at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX brain_reflection_target ON brain_reflection (target_id, at);

-- B11: a journal entry keeps the model that wrote it; a later introduction does not rewrite it.
ALTER TABLE brain_journal ADD COLUMN model text;
UPDATE brain_journal j SET model = s.model FROM brain_session s WHERE s.session = j.session;
