-- I-308: every webhook's duplicate key in one table, whatever its provider (api/inbound.ts): the
-- key is only ever what the provider signed, kept 30 days, far longer than the signed-time window.
-- It replaces GitHub's and Zernio's own tables.
CREATE TABLE inbound_delivery (
	provider text NOT NULL CHECK (provider IN ('github', 'zernio', 'polar', 'postmark')),
	id text NOT NULL,
	received_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (provider, id)
);
CREATE INDEX inbound_delivery_received_idx ON inbound_delivery (received_at);
DROP TABLE github_delivery;
DROP TABLE content_zernio_event;

-- I-308: when each public job path last ran, so a call sooner than its least interval does nothing.
CREATE TABLE job_slot (
	path text PRIMARY KEY,
	at timestamptz NOT NULL
);
