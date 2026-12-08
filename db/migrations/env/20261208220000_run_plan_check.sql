-- I-166: the judge check of a PR is posted again when its intent's open work changes. To do that
-- the judge keeps, per finished run, the PR and the head commit it posted the check on.
ALTER TABLE run_plan ADD COLUMN pr integer;
ALTER TABLE run_plan ADD COLUMN head_sha text;
ALTER TABLE run_plan ADD COLUMN finished_at timestamptz;
