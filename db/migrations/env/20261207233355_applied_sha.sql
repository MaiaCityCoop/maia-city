-- I-94: the main commit whose merge applied a gate change. A commit that does not hold it is
-- measured with the version before.
ALTER TABLE gate_change ADD COLUMN applied_sha text;
