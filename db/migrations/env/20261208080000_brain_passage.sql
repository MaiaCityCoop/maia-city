-- I-98 Brain 2: meaning. Each memory is embedded as passages (the whole text, sentence windows,
-- its lesson apart; api/brain/passages.ts), one vector per (item, model, part). text_hash is the
-- hash of the passage's words: a vector of words that have since changed is never used. Vectors
-- are compared only within one model, so the column has no fixed size; dims records it. No ANN index on purpose:
-- recall filters to the reader's scope first and scans exactly (an index would cut top-k before
-- the filter). A rebuildable cache: words always work without it.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE brain_passage (
	item_id uuid NOT NULL,
	model text NOT NULL,
	part int NOT NULL,
	text_hash text NOT NULL,
	dims int NOT NULL CHECK (dims > 0),
	embedding vector NOT NULL,
	at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (item_id, model, part)
);
