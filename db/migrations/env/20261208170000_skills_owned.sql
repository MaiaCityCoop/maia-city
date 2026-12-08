-- I-130: Stories and Billing are Skills, with fixed UUIDs like the seven before them.
INSERT INTO skill (id, name, line, position) VALUES
  ('5b0e6a1e-3c7d-4f2a-9e01-000000000008', 'Stories',
   'Stories and their posts: what is drafted, what a person approves and what goes out.', 8),
  ('5b0e6a1e-3c7d-4f2a-9e01-000000000009', 'Billing',
   'Citizenship and money: products, subscriptions, webhooks and what only citizens may do.', 9)
ON CONFLICT (id) DO NOTHING;

-- The gates already written for them move in.
UPDATE gate SET skill_id = '5b0e6a1e-3c7d-4f2a-9e01-000000000008', updated_at = now()
WHERE spec->>'path' LIKE 'gates/content%'
   OR spec->>'path' LIKE 'gates/stories%'
   OR spec->>'path' LIKE 'gates/zernio%';

UPDATE gate SET skill_id = '5b0e6a1e-3c7d-4f2a-9e01-000000000009', updated_at = now()
WHERE spec->>'path' LIKE 'gates/billing%';
