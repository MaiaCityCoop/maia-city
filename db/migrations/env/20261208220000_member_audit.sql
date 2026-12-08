-- I-165 Every change on the admin Members page is kept: who did what to whom, and when.
CREATE TABLE IF NOT EXISTS member_audit (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	actor_id text NOT NULL,
	actor_name text NOT NULL,
	action text NOT NULL CHECK (action IN ('invite', 'role')),
	target_id text NOT NULL,
	detail jsonb NOT NULL DEFAULT '{}',
	at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS member_audit_target ON member_audit (target_id, at DESC);
