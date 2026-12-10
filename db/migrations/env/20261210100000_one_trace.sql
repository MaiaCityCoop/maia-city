-- I-275: one trace for every flow. An actor step is a trace record (kind step) about its subject,
-- not a row in a second history. Every record may name its subject (an actor instance, kind:key),
-- the message that caused it and its round trip's correlation id (the root message), and keep
-- structured fields in data. Messages carry their cause and correlation, so a handler's sends and an
-- adapter's answers stay on the trip that started them.
ALTER TABLE trace DROP CONSTRAINT IF EXISTS trace_kind_check;
ALTER TABLE trace ADD CONSTRAINT trace_kind_check CHECK (kind IN
	('note', 'tried', 'rejected', 'tested', 'decided', 'learned', 'blocked', 'measured', 'state', 'step'));
ALTER TABLE trace ADD COLUMN subject text CHECK (length(subject) <= 320);
ALTER TABLE trace ADD COLUMN cause uuid;
ALTER TABLE trace ADD COLUMN correlation uuid;
ALTER TABLE trace ADD COLUMN data jsonb;
CREATE INDEX trace_subject ON trace (subject, seq) WHERE subject IS NOT NULL;
CREATE INDEX trace_correlation ON trace (correlation, seq) WHERE correlation IS NOT NULL;

ALTER TABLE actor_message ADD COLUMN cause uuid;
ALTER TABLE actor_message ADD COLUMN correlation uuid;
UPDATE actor_message SET correlation = id WHERE correlation IS NULL;

-- Once: the engine's recorded steps move into the trace, then their table goes.
INSERT INTO trace (id, kind, title, description, outcome, actor, at, subject, cause, correlation, data)
SELECT s.id, 'step',
	left(s.type || ': ' || s.from_state || ' -> ' || s.to_state, 200),
	left(coalesce(s.error, ''), 280),
	CASE WHEN s.outcome = 'ok' THEN 'ok' ELSE 'fail' END,
	'engine', s.at, left(s.kind || ':' || s.key, 320), s.message, coalesce(m.correlation, s.message),
	jsonb_build_object('kind', s.kind, 'key', s.key, 'message', s.message, 'type', s.type,
		'attempt', s.attempt, 'from', s.from_state, 'to', s.to_state, 'effects', s.effects,
		'sent', s.sent, 'outcome', s.outcome, 'error', s.error, 'ms', s.ms, 'caused_by', m.cause)
FROM actor_step s LEFT JOIN actor_message m ON m.id = s.message
ORDER BY s.seq;
INSERT INTO ref (from_id, rel, to_id)
SELECT id, 'about', key::uuid FROM actor_step
WHERE key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
ON CONFLICT DO NOTHING;
DROP TABLE actor_step;
