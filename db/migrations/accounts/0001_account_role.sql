-- Account system only (Neon branch "live"). Idempotent.
-- Better Auth's own tables (user, session, passkey, jwks, …) are created by api/migrate.ts.

-- Each live account's global role: its default in every environment.
CREATE TABLE IF NOT EXISTS account_role (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  role    text NOT NULL CHECK (role IN ('admin', 'traveler'))
);

-- First account ever is admin; everyone after is a traveler.
CREATE OR REPLACE FUNCTION assign_account_role() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('assign_account_role'));
  INSERT INTO account_role (user_id, role)
  VALUES (NEW.id, CASE WHEN EXISTS (SELECT 1 FROM account_role WHERE role = 'admin')
                       THEN 'traveler' ELSE 'admin' END);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS user_assign_role ON "user";
DROP TRIGGER IF EXISTS user_assign_account_role ON "user";
CREATE TRIGGER user_assign_account_role AFTER INSERT ON "user"
  FOR EACH ROW EXECUTE FUNCTION assign_account_role();
DROP FUNCTION IF EXISTS assign_user_role();

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
