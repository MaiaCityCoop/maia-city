-- The gate kernel (I-6, I-1, I-7): immutable gate versions, measurements (claims from CI),
-- the ratchet's history, and richer verdicts. Only api/judge.ts writes verdict and baseline.

-- One PR serves exactly one intent.
CREATE UNIQUE INDEX intent_pr_unique ON intent (pr_number) WHERE pr_number IS NOT NULL;

-- Immutable gate versions, named by the BLAKE3 hash of their canonical definition.
CREATE TABLE gate_def (
  def_hash    text PRIMARY KEY CHECK (def_hash ~ '^[0-9a-f]{64}$'),
  gate_id     uuid NOT NULL REFERENCES gate (id),
  runner      text NOT NULL CHECK (runner IN ('test', 'proof', 'metric', 'review', 'manual')),
  spec        jsonb NOT NULL,
  rule        text NOT NULL CHECK (rule ~ '^(>=|<=|==|>|<) -?[0-9.]+$'),
  tolerance   double precision NOT NULL DEFAULT 0 CHECK (tolerance >= 0 AND tolerance < 1),
  source_hash text NOT NULL REFERENCES blob (hash),
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gate_def_gate_idx ON gate_def (gate_id, created_at);

ALTER TABLE gate ADD COLUMN state text NOT NULL DEFAULT 'draft'
  CHECK (state IN ('draft', 'active', 'retired'));
ALTER TABLE gate ADD COLUMN activated_by text;
ALTER TABLE gate ADD COLUMN activated_at timestamptz;

-- Claims from CI: accepted ones are judged; rejected ones keep their reason.
CREATE TABLE measurement (
  id          uuid PRIMARY KEY,
  gate_id     uuid NOT NULL,
  def_hash    text NOT NULL,
  commit_sha  text NOT NULL,
  ref         text NOT NULL,
  pr_number   integer,
  value       double precision,
  ms          integer,
  log_hash    text REFERENCES blob (hash),
  run_id      text NOT NULL,
  status      text NOT NULL CHECK (status IN ('accepted', 'rejected')),
  reason      text,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX measurement_gate_idx ON measurement (gate_id, at DESC);

-- The ratchet's history: append-only, one row each time a baseline tightens.
CREATE TABLE baseline (
  id          uuid PRIMARY KEY,
  gate_id     uuid NOT NULL REFERENCES gate (id),
  value       double precision NOT NULL,
  commit_sha  text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX baseline_gate_idx ON baseline (gate_id, at DESC);

ALTER TABLE verdict ADD COLUMN measurement_id uuid;
ALTER TABLE verdict ADD COLUMN limit_value double precision;
ALTER TABLE verdict ADD COLUMN ref text;
ALTER TABLE verdict ADD COLUMN pr_number integer;
CREATE INDEX verdict_pr_idx ON verdict (pr_number, at DESC);

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
