-- I-408: a gate version's source as git names it (sha1 of "blob <length>\0" and its bytes), so the
-- judge can tell which version a commit carries from the commit's tree. Filled by the judge from
-- the stored source, once per version, never from a run.
ALTER TABLE gate_def ADD COLUMN source_oid text CHECK (source_oid ~ '^[0-9a-f]{40}$');
