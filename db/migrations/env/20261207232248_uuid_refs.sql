-- I-86: gates, intents and skills are referenced by UUID only, never by identical content.
-- A gate's version is (gate_id, def_hash): two gates with identical definitions keep two rows.
ALTER TABLE gate_def DROP CONSTRAINT gate_def_pkey;
ALTER TABLE gate_def ADD PRIMARY KEY (gate_id, def_hash);

-- A Skill is an entity with its own UUID; a gate points at it by skill_id, not by its name.
-- The six UUIDs are fixed so every environment agrees on them.
CREATE TABLE skill (
  id       uuid PRIMARY KEY,
  name     text NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 60),
  line     text NOT NULL DEFAULT '' CHECK (length(line) <= 200),
  position integer NOT NULL UNIQUE
);
INSERT INTO skill (id, name, line, position) VALUES
  ('5b0e6a1e-3c7d-4f2a-9e01-000000000001', 'Security', 'Who may judge, report and sign; what can never be forged.', 1),
  ('5b0e6a1e-3c7d-4f2a-9e01-000000000002', 'Delivery', 'How a change travels from PR to live: CI, the queue, promotion, release.', 2),
  ('5b0e6a1e-3c7d-4f2a-9e01-000000000003', 'Coding', 'How the code is written: Bun and TypeScript, seams, one source of truth.', 3),
  ('5b0e6a1e-3c7d-4f2a-9e01-000000000004', 'Intent', 'How work is defined, claimed, recorded and handed back on the board.', 4),
  ('5b0e6a1e-3c7d-4f2a-9e01-000000000005', 'Interface', 'What people see: read-only views, the board, the numbers.', 5),
  ('5b0e6a1e-3c7d-4f2a-9e01-000000000006', 'avenMAIA', 'avenMAIA''s chat, model, memory and what she may do.', 6);
ALTER TABLE gate ADD COLUMN skill_id uuid REFERENCES skill (id);
UPDATE gate g SET skill_id = s.id FROM skill s WHERE s.name = g.skill;
ALTER TABLE gate DROP COLUMN skill;

REVOKE ALL ON skill FROM PUBLIC;
