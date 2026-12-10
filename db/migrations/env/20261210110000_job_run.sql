-- I-277: live keeps a log of its Neon scheduled runs (/jobs/*), so harness.metrics can count the
-- cron slots that had no run. One row per run; the job router writes it and keeps 30 days.
CREATE TABLE job_run (
	path text NOT NULL,
	started_at timestamptz NOT NULL,
	ended_at timestamptz NOT NULL,
	ok boolean NOT NULL,
	PRIMARY KEY (path, started_at)
);
CREATE INDEX job_run_started_idx ON job_run (started_at);
