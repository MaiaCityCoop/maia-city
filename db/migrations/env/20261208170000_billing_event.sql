-- I-134 Billing 2: every Polar webhook applied once. The webhook-id is claimed in the same
-- transaction that applies the event, so a retry of a delivered event changes nothing, and an
-- event whose apply failed is claimed by nobody and comes again.
CREATE TABLE billing_event (
	webhook_id text PRIMARY KEY,
	type text NOT NULL,
	user_id text,
	received_at timestamptz NOT NULL DEFAULT now()
);
