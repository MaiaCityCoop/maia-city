-- I-8: agents pull work. One claim row per intent ever claimed: the holder (an agent's MCP
-- session, else the account) acts only while its lease runs. `token` rises with every new
-- holder (a fencing token), so a holder whose lease lapsed cannot act after a takeover.
-- A released claim keeps its row (holder NULL) so the token keeps rising.
CREATE TABLE claim (
  intent_id  uuid PRIMARY KEY REFERENCES intent (id),
  holder     text,
  agent      text CHECK (length(agent) <= 200),
  actor      text,
  user_id    text,
  token      bigint NOT NULL DEFAULT 1,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

-- Messages for whoever holds an intent's claim, read once through intent.inbox.
CREATE TABLE inbox (
  id        uuid PRIMARY KEY,
  intent_id uuid NOT NULL REFERENCES intent (id),
  body      text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  sender    text NOT NULL,
  at        timestamptz NOT NULL DEFAULT now(),
  seq       bigint GENERATED ALWAYS AS IDENTITY,
  read_at   timestamptz
);
CREATE INDEX inbox_unread_idx ON inbox (intent_id, seq) WHERE read_at IS NULL;

REVOKE ALL ON claim, inbox FROM PUBLIC;
