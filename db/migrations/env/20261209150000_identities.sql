-- I-189: who made something is an identity (a human, an agent or a coop), never a string on the
-- resource. An identity speaks from accounts: a YouTube channel, an X handle, a website, its Maia
-- City account. One account belongs to one identity; clustering moves accounts between
-- identities (merge, split), so what an account authored follows it. kind is NULL for an author
-- read from a link until a person says which kind it is.
CREATE TABLE IF NOT EXISTS identity (
	id uuid PRIMARY KEY,
	kind text CHECK (kind IN ('human', 'agent', 'coop')),
	name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
	note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
	created_by text,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now()
);

-- url: the account's one canonical address (src/lib/accounts.ts); external_id: the platform's
-- own id where there is no public address (a Maia City account is its user id).
CREATE TABLE IF NOT EXISTS identity_account (
	id uuid PRIMARY KEY,
	identity_id uuid NOT NULL REFERENCES identity (id),
	platform text NOT NULL CHECK (platform ~ '^[a-z0-9-]{1,32}$'),
	handle text NOT NULL CHECK (length(handle) BETWEEN 1 AND 200),
	url text CHECK (url ~ '^https?://'),
	external_id text,
	source text NOT NULL CHECK (source IN ('member', 'ingest', 'admin', 'seed')),
	created_at timestamptz NOT NULL DEFAULT now(),
	CHECK (num_nonnulls(url, external_id) >= 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS identity_account_url ON identity_account (platform, url);
CREATE UNIQUE INDEX IF NOT EXISTS identity_account_external ON identity_account (platform, external_id);
CREATE INDEX IF NOT EXISTS identity_account_identity ON identity_account (identity_id);

-- Authorship is a ref like every other link: resource -author-> identity_account.
ALTER TABLE ref DROP CONSTRAINT IF EXISTS ref_rel_check;
ALTER TABLE ref ADD CONSTRAINT ref_rel_check
	CHECK (rel IN ('todo', 'resource', 'requires', 'about', 'author'));

-- The coop itself and its agent.
INSERT INTO identity (id, kind, name, note) VALUES
	('00000000-0000-4000-8000-000000000189', 'coop', 'Maia City', 'The cooperative.'),
	('00000000-0000-4000-8000-000000000190', 'agent', 'avenMAIA', 'The coop''s agent; she acts for the account that signs her in.')
ON CONFLICT (id) DO NOTHING;
INSERT INTO identity_account (id, identity_id, platform, handle, url, external_id, source) VALUES
	('00000000-0000-4000-8000-000000001189', '00000000-0000-4000-8000-000000000189', 'web', 'maia.city', 'https://maia.city', NULL, 'seed'),
	('00000000-0000-4000-8000-000000001190', '00000000-0000-4000-8000-000000000190', 'maia', 'avenMAIA', NULL, 'agent:avenmaia', 'seed')
ON CONFLICT DO NOTHING;

-- Every member is an identity with its Maia City account (new members: api/ops/identities.ts).
WITH m AS (
	SELECT user_id, name, gen_random_uuid() AS id FROM member
	WHERE NOT EXISTS (SELECT 1 FROM identity_account a WHERE a.platform = 'maia' AND a.external_id = member.user_id)
), i AS (
	INSERT INTO identity (id, kind, name) SELECT id, 'human', left(name, 120) FROM m RETURNING id
)
INSERT INTO identity_account (id, identity_id, platform, handle, external_id, source)
SELECT gen_random_uuid(), m.id, 'maia', left(m.name, 200), m.user_id, 'member' FROM m JOIN i ON i.id = m.id;
