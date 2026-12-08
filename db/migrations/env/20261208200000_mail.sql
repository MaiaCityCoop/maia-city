-- I-148: every mail this environment sends or receives, kept as a universal inbox only admins
-- read. Written only by the mail module (out) and the Postmark webhook route (in, events).

CREATE TABLE mail_message (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	direction text NOT NULL CHECK (direction IN ('out', 'in')),
	stream text NOT NULL,
	from_address text NOT NULL,
	to_address text NOT NULL,
	subject text NOT NULL DEFAULT '',
	text_body text NOT NULL DEFAULT '',
	html_body text,
	-- The flow and template that sent it (out); null for inbound mail.
	flow text,
	template text,
	user_id text,
	-- Postmark's MessageID: what its events name, and what makes an inbound delivery apply once.
	postmark_id text UNIQUE,
	-- out: local (outbox, no Postmark), sent, delivered, opened, clicked, bounced, spam,
	-- unsubscribed or failed; in: received.
	status text NOT NULL,
	-- Inbound attachments: name, type and size only, never the content.
	attachments jsonb NOT NULL DEFAULT '[]',
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mail_message_created ON mail_message (created_at DESC);

-- Postmark's events on our mails. Postmark sends no event id, so the key is made from the
-- record's type, message, own id and time: a retried delivery claims the same key and applies
-- nothing the second time.
CREATE TABLE mail_event (
	key text PRIMARY KEY,
	postmark_id text NOT NULL,
	type text NOT NULL,
	at timestamptz,
	detail jsonb NOT NULL DEFAULT '{}',
	received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mail_event_message ON mail_event (postmark_id);
