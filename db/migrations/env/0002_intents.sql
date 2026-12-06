-- Intents and the universal entities they reference (todos, resources, trace, gates, blobs).
-- Nothing is owned by an intent: everything stands alone and is connected through `ref`.
-- Realtime needs a primary key and no RLS on every table.

-- The old Kanban board is replaced by intents.
DROP TABLE IF EXISTS todo;

-- One piece of work and its memory, from idea to live.
CREATE TABLE intent (
  id          uuid PRIMARY KEY,
  seq         bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  title       text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 280),
  goal        text NOT NULL DEFAULT '',
  research    text NOT NULL DEFAULT '',
  state       text NOT NULL DEFAULT 'idea' CHECK (state IN
                ('idea', 'defined', 'working', 'merged', 'testing', 'proposal', 'live', 'archived')),
  position    double precision NOT NULL DEFAULT 0,
  branch      text,
  pr_number   integer,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  state_since timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX intent_board_idx ON intent (state, position, seq);

-- A checklist item, about whatever references it.
CREATE TABLE todo (
  id         uuid PRIMARY KEY,
  title      text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  done       boolean NOT NULL DEFAULT false,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Content-addressed bytes: the BLAKE3 hash (hex) is the name. Stored once, never changed.
CREATE TABLE blob (
  hash         text PRIMARY KEY CHECK (hash ~ '^[0-9a-f]{64}$'),
  size         bigint NOT NULL CHECK (size >= 0),
  content_type text NOT NULL,
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- A link to anything: a URL, one of our blobs, or another entity (e.g. an intent).
CREATE TABLE resource (
  id         uuid PRIMARY KEY,
  kind       text NOT NULL CHECK (kind IN
               ('paper', 'article', 'doc', 'issue', 'pr', 'design', 'file', 'code', 'video', 'intent', 'other')),
  title      text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  note       text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  url        text CHECK (url ~ '^https?://'),
  blob_hash  text REFERENCES blob (hash),
  target_id  uuid,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(url, blob_hash, target_id) = 1)
);

-- Structured memory: compact records agents and people write while working. Append-only.
CREATE TABLE trace (
  id       uuid PRIMARY KEY,
  kind     text NOT NULL CHECK (kind IN
             ('note', 'tried', 'rejected', 'tested', 'decided', 'learned', 'blocked', 'measured', 'state')),
  what     text NOT NULL CHECK (length(what) BETWEEN 1 AND 200),
  why      text NOT NULL DEFAULT '' CHECK (length(why) <= 200),
  outcome  text NOT NULL DEFAULT 'ok' CHECK (outcome IN ('ok', 'fail', 'open')),
  evidence text[] NOT NULL DEFAULT '{}',
  session  text,
  actor    text NOT NULL,
  at       timestamptz NOT NULL DEFAULT now()
);

-- A gate: one measure, one rule, one strength. Global gates apply to every intent.
CREATE TABLE gate (
  id          uuid PRIMARY KEY,
  seq         bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  title       text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  runner      text NOT NULL CHECK (runner IN ('test', 'proof', 'metric', 'review', 'manual')),
  spec        jsonb NOT NULL DEFAULT '{}',
  rule        text NOT NULL DEFAULT '== 1' CHECK (rule ~ '^(>=|<=|==|>|<) -?[0-9.]+$'),
  strength    text NOT NULL CHECK (strength IN ('proved', 'tested', 'measured', 'reviewed', 'guideline')),
  scope       text NOT NULL DEFAULT 'referenced' CHECK (scope IN ('global', 'referenced')),
  baseline    double precision,
  def_hash    text,
  owner       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- The judge's decisions. Only the judge writes here (no op does yet). Append-only.
CREATE TABLE verdict (
  id         uuid PRIMARY KEY,
  gate_id    uuid NOT NULL REFERENCES gate (id),
  def_hash   text NOT NULL,
  commit_sha text NOT NULL,
  value      double precision NOT NULL,
  pass       boolean NOT NULL,
  judge      text NOT NULL,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verdict_gate_idx ON verdict (gate_id, at DESC);

-- The one way entities point at each other: (from) -[rel]-> (to).
--   intent -todo-> todo, intent -resource-> resource, intent -requires-> gate, trace -about-> any
CREATE TABLE ref (
  from_id    uuid NOT NULL,
  to_id      uuid NOT NULL,
  rel        text NOT NULL CHECK (rel IN ('todo', 'resource', 'requires', 'about')),
  position   double precision NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (from_id, rel, to_id)
);
CREATE INDEX ref_to_idx ON ref (to_id, rel);

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
