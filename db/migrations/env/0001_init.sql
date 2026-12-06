-- Every environment (live, next, main, preview/*, localhost). Idempotent.
REVOKE ALL ON SCHEMA public FROM PUBLIC;

-- Who has used this environment, and their role here.
-- role NULL = inherit live_role (the account's role on live).
CREATE TABLE IF NOT EXISTS member (
  user_id   text PRIMARY KEY,
  name      text NOT NULL,
  live_role text NOT NULL CHECK (live_role IN ('admin', 'traveler')),
  role      text CHECK (role IN ('admin', 'traveler')),
  last_seen timestamptz NOT NULL DEFAULT now()
);

-- Kanban cards. Realtime needs a primary key and no RLS.
CREATE TABLE IF NOT EXISTS todo (
  id              uuid PRIMARY KEY,
  title           text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  status          text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
  position        double precision NOT NULL DEFAULT 0,
  attachment_key  text,
  attachment_name text,
  created_by      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
-- Accounts live elsewhere, so cards point at this environment's members.
ALTER TABLE todo DROP CONSTRAINT IF EXISTS todo_created_by_fkey;
CREATE INDEX IF NOT EXISTS todo_position_idx ON todo (position, created_at);

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
