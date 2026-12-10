-- I-305: granting access is a person's act. A role change on the account system asks the person
-- for a fresh passkey step-up: members.role_challenge keeps one challenge bound to who asks, whose
-- role and to what, for five minutes; members.set_role spends it once.
CREATE TABLE role_step_up (
	challenge text PRIMARY KEY,
	user_id text NOT NULL,
	target_id text NOT NULL,
	role text CHECK (role IN ('admin', 'traveler')),
	expires_at timestamptz NOT NULL
);
CREATE INDEX role_step_up_user ON role_step_up (user_id, target_id);
