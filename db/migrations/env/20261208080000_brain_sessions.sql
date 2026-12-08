-- I-99: who a session says it is, and the write rate of each account.

-- The model an agent session signs with. Rows carry their session, so a signature follows them.
CREATE TABLE brain_session (
	session text PRIMARY KEY,
	model text NOT NULL,
	name text NOT NULL DEFAULT '',
	agent text NOT NULL,
	person text NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);

-- Writes to the brain per account and minute.
CREATE TABLE brain_rate (
	account text NOT NULL,
	minute timestamptz NOT NULL,
	n int NOT NULL DEFAULT 1,
	PRIMARY KEY (account, minute)
);
