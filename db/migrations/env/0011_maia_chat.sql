-- I-35: avenMAIA remembers. Each admin's conversation with her, append-only: no op updates or
-- deletes a row. `steps` keeps her tool calls of an answer in summary ({ tool, input, ok }).
CREATE TABLE maia_message (
  id      uuid PRIMARY KEY,
  user_id text NOT NULL,
  seq     bigint GENERATED ALWAYS AS IDENTITY,
  role    text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  steps   jsonb NOT NULL DEFAULT '[]',
  at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX maia_message_user_idx ON maia_message (user_id, seq);

REVOKE ALL ON maia_message FROM PUBLIC;
