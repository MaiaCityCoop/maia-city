-- I-101 Brain 5: the brain keeps itself. A cycle is shallow (every 4 hours) or deep (once a day),
-- and the opt-in jobs exist switched off, with no budget, until a person switches them.
ALTER TABLE brain_cycle
	ADD COLUMN depth text NOT NULL DEFAULT 'shallow' CHECK (depth IN ('shallow', 'deep'));

CREATE TABLE brain_job (
	job text PRIMARY KEY CHECK (job IN ('dream', 'own_hour', 'days_work')),
	enabled boolean NOT NULL DEFAULT false,
	spend_limit_cents int NOT NULL DEFAULT 0 CHECK (spend_limit_cents >= 0),
	spent_cents int NOT NULL DEFAULT 0 CHECK (spent_cents >= 0),
	changed_by text,
	changed_at timestamptz,
	CHECK (NOT enabled OR spend_limit_cents > 0)
);
INSERT INTO brain_job (job) VALUES ('dream'), ('own_hour'), ('days_work');
