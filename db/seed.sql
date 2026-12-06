-- Seed data for non-live environments (main, next, preview/*, localhost).
-- Only fills an empty board, so re-running never duplicates.
INSERT INTO intent (id, title, description, state, position)
SELECT * FROM (VALUES
  ('00000000-0000-4000-8000-000000000001'::uuid, 'Sketch the first district', 'A first map of where people live and work.', 'idea', 1::float8),
  ('00000000-0000-4000-8000-000000000002'::uuid, 'Invite the first travelers', 'Ten people who try the city and tell us what breaks.', 'defined', 2),
  ('00000000-0000-4000-8000-000000000003'::uuid, 'Pick a name for the plaza', 'One name everyone can say.', 'working', 3),
  ('00000000-0000-4000-8000-000000000004'::uuid, 'Found Maia City', 'The city exists and people can sign in.', 'live', 4)
) AS seed(id, title, description, state, position)
WHERE NOT EXISTS (SELECT 1 FROM intent);
