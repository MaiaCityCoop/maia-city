-- Trace records take the shape of every other entity: title, description, Markdown summary.
-- Their evidence becomes resources, which now also name commits, PRs, branches, files and paths.

-- Resources: new kinds, and a locator (a commit sha, PR number, branch name or repo path).
ALTER TABLE resource DROP CONSTRAINT IF EXISTS resource_kind_check;
ALTER TABLE resource ADD CONSTRAINT resource_kind_check CHECK (kind IN
  ('paper', 'article', 'doc', 'issue', 'pr', 'commit', 'branch', 'file', 'path', 'design', 'code',
   'video', 'intent', 'other'));
ALTER TABLE resource ADD COLUMN locator text CHECK (length(locator) BETWEEN 1 AND 500);
ALTER TABLE resource DROP CONSTRAINT IF EXISTS resource_check;
ALTER TABLE resource ADD CONSTRAINT resource_one_target
  CHECK (num_nonnulls(url, blob_hash, target_id, locator) = 1);

-- Trace: what -> title, why -> description, detail -> summary.
ALTER TABLE trace RENAME COLUMN what TO title;
ALTER TABLE trace RENAME COLUMN why TO description;
ALTER TABLE trace RENAME COLUMN detail TO summary;
ALTER TABLE trace DROP CONSTRAINT IF EXISTS trace_what_check;
ALTER TABLE trace DROP CONSTRAINT IF EXISTS trace_why_check;
ALTER TABLE trace DROP CONSTRAINT IF EXISTS trace_detail_check;
ALTER TABLE trace ADD CONSTRAINT trace_title_check CHECK (length(title) BETWEEN 1 AND 200);
ALTER TABLE trace ADD CONSTRAINT trace_description_check CHECK (length(description) <= 280);
ALTER TABLE trace ADD CONSTRAINT trace_summary_check CHECK (length(summary) <= 8000);

-- Evidence strings become resources linked from their record (trace -resource-> resource).
CREATE TEMP TABLE evidence_move ON COMMIT DROP AS
  SELECT gen_random_uuid() AS id, t.id AS trace_id, e.value AS ev, e.n
  FROM trace t, unnest(t.evidence) WITH ORDINALITY AS e(value, n);
INSERT INTO resource (id, kind, title, url, locator, created_by)
  SELECT id, 'other', left(ev, 200),
         CASE WHEN ev ~ '^https?://' THEN ev END,
         CASE WHEN ev !~ '^https?://' THEN left(ev, 500) END, 'migration'
  FROM evidence_move;
INSERT INTO ref (from_id, rel, to_id, position)
  SELECT trace_id, 'resource', id, n FROM evidence_move;
ALTER TABLE trace DROP COLUMN evidence;
