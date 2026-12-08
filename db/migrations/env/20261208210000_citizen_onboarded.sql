-- I-159: a citizen has gone through the whole onboarding. An invite is redeemed by billing.checkout
-- while it holds, and a payment counts as citizenship only for a person who reached level 3.
ALTER TABLE onboarding_invite ADD COLUMN redeemed_by text;
ALTER TABLE onboarding_invite ADD COLUMN redeemed_at timestamptz;
CREATE INDEX onboarding_invite_redeemed ON onboarding_invite (redeemed_by);
-- Written for every row by api/ops/citizen.ts, the one writer; the rows before it are set below.
ALTER TABLE billing_citizen ADD COLUMN onboarded boolean NOT NULL DEFAULT true;

-- I-146's checkouts redeemed an invite without recording it: for each paying person with a
-- verified email, their newest invite made before the payment counts as the one redeemed.
UPDATE onboarding_invite i SET redeemed_by = c.user_id, redeemed_at = c.updated_at
FROM billing_citizen c JOIN member m ON m.user_id = c.user_id
WHERE m.email IS NOT NULL AND c.status IN ('active', 'trialing')
  AND i.id = (
    SELECT i2.id FROM onboarding_invite i2
    WHERE (i2.invitee_user_id = c.user_id OR lower(i2.invitee_email) = lower(m.email))
      AND i2.created_at <= c.updated_at
    ORDER BY i2.expires_at DESC LIMIT 1);

-- Every payment we hold, under the rule: paid without the onboarding is not citizenship.
UPDATE billing_citizen c SET onboarded =
  EXISTS (SELECT 1 FROM member m WHERE m.user_id = c.user_id AND m.email IS NOT NULL)
  AND EXISTS (SELECT 1 FROM onboarding_invite i WHERE i.redeemed_by = c.user_id);
