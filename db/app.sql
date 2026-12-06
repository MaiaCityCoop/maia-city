-- App schema. Idempotent: safe to run on every deploy.

-- Lock down: nothing for PUBLIC; only the owner role (used by the API) touches data.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

-- First user to sign up becomes admin; everyone after is a traveler.
-- Advisory lock makes two simultaneous first sign-ups safe.
CREATE OR REPLACE FUNCTION assign_user_role() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('assign_user_role'));
  IF EXISTS (SELECT 1 FROM "user" WHERE role = 'admin') THEN
    NEW.role := 'traveler';
  ELSE
    NEW.role := 'admin';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS user_assign_role ON "user";
CREATE TRIGGER user_assign_role BEFORE INSERT ON "user"
  FOR EACH ROW EXECUTE FUNCTION assign_user_role();

-- Kanban cards. Realtime needs a primary key and no RLS.
CREATE TABLE IF NOT EXISTS todo (
  id              uuid PRIMARY KEY,
  title           text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  status          text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done')),
  position        double precision NOT NULL DEFAULT 0,
  attachment_key  text,
  attachment_name text,
  created_by      text REFERENCES "user"(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS todo_position_idx ON todo (position, created_at);
