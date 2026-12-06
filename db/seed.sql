-- Seed data for non-live environments (main, next, preview/*, localhost).
-- Only fills an empty board, so re-running never duplicates.
INSERT INTO todo (id, title, status, position)
SELECT * FROM (VALUES
  ('00000000-0000-4000-8000-000000000001'::uuid, 'Sketch the first district', 'todo', 1::float8),
  ('00000000-0000-4000-8000-000000000002'::uuid, 'Invite the first travelers', 'todo', 2),
  ('00000000-0000-4000-8000-000000000003'::uuid, 'Pick a name for the plaza', 'doing', 3),
  ('00000000-0000-4000-8000-000000000004'::uuid, 'Found Maia City', 'done', 4)
) AS seed(id, title, status, position)
WHERE NOT EXISTS (SELECT 1 FROM todo);
