-- I-11: a release is the tested next commit and the intents it carries, waiting in Proposal for
-- one person's passkey signature. Opened by CI when next passes; signed from the board; the
-- signed record (digest, nonce, WebAuthn assertion) lets anyone check what was approved.
CREATE TABLE release (
  id uuid PRIMARY KEY,
  seq bigserial UNIQUE,
  next_sha text NOT NULL CHECK (next_sha ~ '^[0-9a-f]{40}$'),
  intents uuid[] NOT NULL,
  digest text NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'signed', 'superseded')),
  nonce text,
  challenge text,
  challenge_user text,
  challenge_expires timestamptz,
  signed_by text,
  signer_name text,
  credential_id text,
  assertion jsonb,
  signed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX release_next_sha ON release (next_sha);
