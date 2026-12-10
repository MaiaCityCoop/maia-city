-- I-402: a write the service refused (a missing App permission, a 404 that holds) parks: it is
-- tried again after an hour, nothing waits behind it, and the watch's outbox_parked signal names it.
ALTER TABLE forge_outbox ADD COLUMN parked_at timestamptz;
