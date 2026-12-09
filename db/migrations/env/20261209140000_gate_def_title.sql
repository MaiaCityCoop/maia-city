-- I-190: a gate's version says what it tests. gate.define stores the title and description it was
-- given on the version, and the judge copies them onto the gate when it activates that version
-- (null keeps the gate's own). The active versions start with the gate's current words.
ALTER TABLE gate_def ADD COLUMN title text CHECK (title IS NULL OR length(title) BETWEEN 1 AND 120);
ALTER TABLE gate_def ADD COLUMN description text CHECK (description IS NULL OR length(description) <= 4000);
UPDATE gate_def d SET title = g.title, description = g.description
FROM gate g WHERE d.gate_id = g.id AND d.def_hash = g.def_hash;

-- I-176 left six gates active on versions whose words were given to gate.define and dropped
-- (three of them with titles asserting the opposite). They take them now (no rows where absent).
UPDATE gate_def d SET title = v.title, description = v.description
FROM gate g, (VALUES
  ('094a5edc-bbd1-4040-8f5f-e1b768ef0ba3'::uuid, 'avenMAIA coordinates and defines, as her person may',
   'I-176: through her chat avenMAIA creates, delegates and messages, writes goal and research, adds todos, requires gates and moves an intent to any state; outside her group (gate.define) she is refused with authorize''s code (forbidden), and a refusal ends her turn without asking the model again.'),
  ('72aa7893-dc89-4033-a906-5562ec8e2899'::uuid, 'avenMAIA is a subset of her account, decided by authorize',
   'I-176: avenMAIA does full intent, todo, trace and resource management through her chat; outside her group and beyond her person she is refused with authorize''s own code (forbidden), and a refusal ends her turn (I-42). api/maia-policy.ts and not_for_avenmaia are gone.'),
  ('f18df5f5-c3a0-4ba8-93ec-4b79888ee88d'::uuid, 'avenMAIA edits intents as her person may',
   'I-176: intent.update is decided by authorize alone. An admin''s avenMAIA may change any field of an intent in any state; a traveler''s may not, because the traveler may not (forbidden).'),
  ('2b840617-3a9e-4619-a879-1d88e7a30395'::uuid, 'avenMAIA has full brain access',
   'Every brain op is avenMAIA''s for the admin she talks to (except person-only and Claude-Code-only ones), decided by authorize alone (I-176). It runs through her real chat: capture standing, correct, handoff and forget. A refusal names the op and authorize''s code, never not_for_avenmaia.'),
  ('f3fb8a97-f2d6-492d-b4c3-e1ad1bbfd9f5'::uuid, 'Any link becomes a resource read from its source, through one pipeline',
   'resource.ingest: a YouTube video keeps title, thumbnail and transcript (Zernio for our channel, Supadata for others, partial with neither); a web page keeps Open Graph data and readable text; the model writes a description of at most 3 sentences and an overview-plus-points summary only from a verified answer; a link is kept once; private addresses are refused; authorize lets avenMAIA ingest (I-176).'),
  ('7d5cd124-9b4a-4f99-9506-53963e26da81'::uuid, 'Access is decided only by capabilities',
   'I-172/I-176: counts access decisions made outside api/access: role comparisons, agent gating, hand-written op-name lists, mcp:false exposure flags, and input-shape rules (a call''s op compared to an op name or family: maia-policy.ts''s allowedShape). 7 on main before I-176, 0 after. Must stay 0.')
) AS v(id, title, description)
WHERE g.id = v.id AND d.gate_id = g.id AND d.def_hash = g.def_hash;
UPDATE gate g SET title = d.title, description = d.description
FROM gate_def d
WHERE d.gate_id = g.id AND d.def_hash = g.def_hash AND d.title IS NOT NULL
  AND g.id IN ('094a5edc-bbd1-4040-8f5f-e1b768ef0ba3', '72aa7893-dc89-4033-a906-5562ec8e2899',
               'f18df5f5-c3a0-4ba8-93ec-4b79888ee88d', '2b840617-3a9e-4619-a879-1d88e7a30395',
               'f3fb8a97-f2d6-492d-b4c3-e1ad1bbfd9f5', '7d5cd124-9b4a-4f99-9506-53963e26da81');
