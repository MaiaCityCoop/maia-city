-- I-103: a seventh Skill, Brain, holds every Brain gate and guideline. Its UUID is fixed, like
-- the six before it, so every environment agrees on it.
INSERT INTO skill (id, name, line, position) VALUES
  ('5b0e6a1e-3c7d-4f2a-9e01-000000000007', 'Brain',
   'The shared brain: what it keeps, how it forgets, what it tells agents and what people see of it.', 7)
ON CONFLICT (id) DO NOTHING;

-- Every gate already written for the brain moves into it: a gate under gates/brain*, or one a
-- Brain intent requires. One Skill per gate, so the brain's security gates move too.
UPDATE gate g SET skill_id = '5b0e6a1e-3c7d-4f2a-9e01-000000000007', updated_at = now()
WHERE g.skill_id IS DISTINCT FROM '5b0e6a1e-3c7d-4f2a-9e01-000000000007'
  AND (g.spec->>'path' LIKE 'gates/brain%'
    OR EXISTS (SELECT 1 FROM ref r JOIN intent i ON i.id = r.from_id
               WHERE r.rel = 'requires' AND r.to_id = g.id AND i.title ~ '^Brain [0-9]+:'));
