-- I-169: a link read by resource.ingest keeps what it is (subtype: youtube, web, ...), what was
-- written about it (description, summary), the original it was written from (source_hash: the
-- transcript or the page's text) and its picture (thumbnail_hash), with the platform's extras in
-- meta and whether the original could be read (status). Rows added before keep nulls and 'ready'.
ALTER TABLE resource
  ADD COLUMN subtype text CHECK (subtype ~ '^[a-z0-9-]{1,32}$'),
  ADD COLUMN description text CHECK (length(description) <= 4000),
  ADD COLUMN summary text CHECK (length(summary) <= 2000),
  ADD COLUMN source_hash text REFERENCES blob (hash),
  ADD COLUMN thumbnail_hash text REFERENCES blob (hash),
  ADD COLUMN meta jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN status text NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'partial'));

-- One ingested resource per link: a second ingest of the same URL returns the first.
CREATE UNIQUE INDEX resource_ingested_url ON resource (url) WHERE subtype IS NOT NULL;
