-- I-241: which attempt of the run the pinned plan belongs to. A re-run of the run (a new attempt,
-- same run id) plans again when the PR's intent or its proposed gate versions changed since.
ALTER TABLE run_plan ADD COLUMN attempt integer NOT NULL DEFAULT 1;
