-- I-260: what an intent needs before its work may start is a link between intents, not a phrase in
-- its description. A need is met at its level: 'merged' (the code is on main: merged, proposal,
-- shipping or live) or 'live' (the behaviour runs on live). One that is archived never lands.
CREATE TABLE intent_need (
	intent_id uuid NOT NULL REFERENCES intent (id) ON DELETE CASCADE,
	need_id uuid NOT NULL REFERENCES intent (id) ON DELETE CASCADE,
	level text NOT NULL DEFAULT 'merged' CHECK (level IN ('merged', 'live')),
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (intent_id, need_id),
	CHECK (intent_id <> need_id)
);
CREATE INDEX intent_need_need_idx ON intent_need (need_id);

-- Once: today's description phrases (I-152's "needs I-1", "after I-1 and I-2", "blocked by",
-- "depends on", "waits for") become links at level merged. After this a description is prose only.
INSERT INTO intent_need (intent_id, need_id)
SELECT DISTINCT i.id, n.id
FROM intent i
CROSS JOIN LATERAL regexp_matches(
	i.description,
	'\m(?:needs|after|blocked by|depends on|waits for)\s+(I-\d+(?:(?:\s*,\s*|\s+and\s+)I-\d+)*)',
	'gi'
) AS said (m)
CROSS JOIN LATERAL regexp_matches(said.m[1], 'I-(\d+)', 'gi') AS named (s)
JOIN intent n ON n.seq = named.s[1]::bigint
WHERE n.id <> i.id
ON CONFLICT DO NOTHING;
