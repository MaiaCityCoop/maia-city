-- I-126 Content 1: a story derives posts. Who wrote each row is kept; agent is '' for a person.
CREATE TABLE content_story (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	seq bigserial NOT NULL,
	title text NOT NULL CHECK (btrim(title) <> ''),
	-- the origin: what happened
	body text NOT NULL DEFAULT '',
	agent text NOT NULL,
	person text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE content_post (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	seq bigserial NOT NULL,
	story_id uuid NOT NULL REFERENCES content_story (id),
	platform text NOT NULL,
	type text NOT NULL,
	content jsonb NOT NULL,
	scheduled_at timestamptz,
	state text NOT NULL DEFAULT 'draft' CHECK (state IN (
		'draft', 'review', 'approved', 'scheduled', 'publishing', 'posted', 'failed', 'dropped'
	)),
	approved_by text,
	approved_at timestamptz,
	-- written by the publisher
	external_id text,
	url text,
	error text,
	agent text NOT NULL,
	person text NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX content_post_story ON content_post (story_id);
