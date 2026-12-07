-- I-78: after main the stages are Merged (on main; on next it is being checked), Proposal (next's
-- checks passed: waiting for the one passkey signature, all of it signable) and Shipping (signed,
-- the release to live is running). The old 'testing' (on next, not yet green) is 'merged' with
-- next_at set; the old 'proposal' stays 'proposal'; intents of a signed release that is not live
-- yet are 'shipping'.
ALTER TABLE intent ADD COLUMN next_at timestamptz;
UPDATE intent SET next_at = state_since WHERE state IN ('testing', 'proposal');
ALTER TABLE intent DROP CONSTRAINT IF EXISTS intent_state_check;
UPDATE intent SET state = 'shipping'
  WHERE state = 'proposal' AND id IN (SELECT unnest(intents) FROM release WHERE state = 'signed');
UPDATE intent SET state = 'merged' WHERE state = 'testing';
ALTER TABLE intent ADD CONSTRAINT intent_state_check CHECK (state IN
  ('idea', 'defined', 'working', 'merged', 'proposal', 'shipping', 'live', 'archived'));
