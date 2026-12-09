-- I-192: resources are artifacts. Samuel, 2026-12-09: "globally rename resources to artifacts,
-- that fits better what they are", and "intents and PRs dont belong in our artifact store".
-- An artifact is exactly a file we store (blob_hash) or a link elsewhere (url). Records (intents,
-- gates) are named with an 'about' link; our own repository's history (PRs, commits, branches,
-- paths, CI runs, settings) lives on the intent and the verdicts and is not stored as an artifact.

-- 1. A link to a record becomes 'about': the record itself (I-88), or a row that pointed at one.
INSERT INTO ref (from_id, to_id, rel, position, created_at)
SELECT x.from_id, x.to_id, 'about', x.position, x.created_at
FROM ref x
WHERE x.rel = 'resource'
	AND (x.to_id IN (SELECT id FROM intent) OR x.to_id IN (SELECT id FROM gate))
ON CONFLICT (from_id, rel, to_id) DO NOTHING;
INSERT INTO ref (from_id, to_id, rel, position, created_at)
SELECT x.from_id, r.target_id, 'about', x.position, x.created_at
FROM ref x JOIN resource r ON r.id = x.to_id
WHERE x.rel = 'resource' AND r.target_id IS NOT NULL
ON CONFLICT (from_id, rel, to_id) DO NOTHING;
DELETE FROM ref
WHERE rel = 'resource'
	AND (to_id IN (SELECT id FROM intent) OR to_id IN (SELECT id FROM gate));

-- 2. Rows that are not artifacts go, with every link to them: record pointers, repository
--    locators (pr, commit, branch, path) and links into our own repository. A row a published
--    post still names (content_post) is kept.
DELETE FROM ref
WHERE to_id IN (SELECT id FROM resource WHERE (target_id IS NOT NULL
		OR locator IS NOT NULL
		OR kind IN ('intent', 'pr', 'commit', 'branch', 'path')
		OR url ~* '^https://github\.com/MaiaCityCoop/maia\.city(/|$)')
	AND id NOT IN (SELECT resource_id FROM content_post WHERE resource_id IS NOT NULL))
	OR from_id IN (SELECT id FROM resource WHERE (target_id IS NOT NULL
		OR locator IS NOT NULL
		OR kind IN ('intent', 'pr', 'commit', 'branch', 'path')
		OR url ~* '^https://github\.com/MaiaCityCoop/maia\.city(/|$)')
	AND id NOT IN (SELECT resource_id FROM content_post WHERE resource_id IS NOT NULL));
DELETE FROM resource WHERE (target_id IS NOT NULL
		OR locator IS NOT NULL
		OR kind IN ('intent', 'pr', 'commit', 'branch', 'path')
		OR url ~* '^https://github\.com/MaiaCityCoop/maia\.city(/|$)')
	AND id NOT IN (SELECT resource_id FROM content_post WHERE resource_id IS NOT NULL);

-- A row kept for a post keeps its link under a kind that stays.
UPDATE resource SET kind = 'other' WHERE kind IN ('intent', 'pr', 'commit', 'branch', 'path');

-- 3. The table holds only artifacts: exactly one of url and blob_hash, of the kinds you open.
ALTER TABLE resource DROP CONSTRAINT IF EXISTS resource_one_target;
ALTER TABLE resource DROP CONSTRAINT IF EXISTS resource_no_record_copy;
ALTER TABLE resource DROP CONSTRAINT IF EXISTS resource_kind_check;
ALTER TABLE resource DROP COLUMN target_id;
ALTER TABLE resource DROP COLUMN locator;

-- 4. One name: artifact.
ALTER TABLE resource RENAME TO artifact;
ALTER TABLE content_post RENAME COLUMN resource_id TO artifact_id;
ALTER TABLE artifact RENAME CONSTRAINT resource_summary_check TO artifact_summary_check;
ALTER INDEX resource_pkey RENAME TO artifact_pkey;
ALTER INDEX resource_ingested_url RENAME TO artifact_ingested_url;
ALTER TABLE artifact ADD CONSTRAINT artifact_one_target CHECK (num_nonnulls(url, blob_hash) = 1);
ALTER TABLE artifact ADD CONSTRAINT artifact_kind_check CHECK (kind IN
	('paper', 'article', 'doc', 'issue', 'design', 'file', 'code', 'video', 'image', 'other'));

-- 5. An intent or a trace record keeps its artifacts with rel 'artifact'.
ALTER TABLE ref DROP CONSTRAINT IF EXISTS ref_rel_check;
UPDATE ref SET rel = 'artifact' WHERE rel = 'resource';
ALTER TABLE ref ADD CONSTRAINT ref_rel_check
	CHECK (rel IN ('todo', 'artifact', 'requires', 'about', 'author'));
