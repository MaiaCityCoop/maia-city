-- I-146 Onboarding. Levels are derived (api/onboarding/levels.ts), never stored: from the verified
-- email the token carries, an invite here, citizenship (billing_citizen) and a village here.

-- The verified email the live token last carried, so a person can be invited by their user id.
ALTER TABLE member ADD COLUMN IF NOT EXISTS email text;
-- When this environment sent the level 2 mail: once, the first time it saw the verified email.
ALTER TABLE member ADD COLUMN IF NOT EXISTS level2_mailed_at timestamptz;

-- Level 3 is invite only: a citizen or an admin invites a person (by user id or by email), who
-- has 24 hours to redeem it through the Polar checkout.
CREATE TABLE onboarding_invite (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	inviter_id text NOT NULL,
	invitee_user_id text,
	invitee_email text,
	created_at timestamptz NOT NULL DEFAULT now(),
	expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
	CHECK (invitee_user_id IS NOT NULL OR invitee_email IS NOT NULL)
);
CREATE INDEX onboarding_invite_user ON onboarding_invite (invitee_user_id);
CREATE INDEX onboarding_invite_email ON onboarding_invite (lower(invitee_email));

-- The village a citizen joins: a mock with one village for now.
CREATE TABLE village (
	id text PRIMARY KEY,
	name text NOT NULL
);
INSERT INTO village (id, name) VALUES ('maia-prima', 'Maia Prima') ON CONFLICT DO NOTHING;

CREATE TABLE village_member (
	user_id text PRIMARY KEY,
	village_id text NOT NULL REFERENCES village (id),
	joined_at timestamptz NOT NULL DEFAULT now()
);
