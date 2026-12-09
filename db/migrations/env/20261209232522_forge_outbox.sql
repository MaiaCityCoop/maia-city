-- I-249: every GitHub write live makes is a row here first (a check, a dispatch). Rows with the same
-- key merge while unsent: the newest body wins, so a burst of judge posts for one commit is one
-- write. A drain sends due rows under a budget below GitHub's limits; a refused one (403, 429)
-- waits until not_before and is sent again, never lost. Sent rows are kept a day for the budget.
CREATE TABLE forge_outbox (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	key text NOT NULL,
	kind text NOT NULL CHECK (kind IN ('check', 'dispatch')),
	body jsonb NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	not_before timestamptz NOT NULL DEFAULT now(),
	attempts integer NOT NULL DEFAULT 0,
	error text,
	sent_at timestamptz
);
-- One unsent row per key: the merge point.
CREATE UNIQUE INDEX forge_outbox_pending ON forge_outbox (key) WHERE sent_at IS NULL;
CREATE INDEX forge_outbox_due ON forge_outbox (not_before) WHERE sent_at IS NULL;
CREATE INDEX forge_outbox_sent ON forge_outbox (sent_at) WHERE sent_at IS NOT NULL;
