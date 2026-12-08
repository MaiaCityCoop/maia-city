-- I-123: dreaming is always on and runs only in Claude Code sessions through the maia mod
-- (Samuel, 2026-12-08). It is no longer a job a person switches, so its row and its place in the
-- check go; own_hour and days_work stay as they are.
DELETE FROM brain_job WHERE job = 'dream';
ALTER TABLE brain_job DROP CONSTRAINT brain_job_job_check;
ALTER TABLE brain_job ADD CONSTRAINT brain_job_job_check CHECK (job IN ('own_hour', 'days_work'));

-- One row per dream a Claude Code session took: the lease while finished_at is empty.
CREATE TABLE brain_dream (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	session text NOT NULL,
	agent text NOT NULL,
	person text NOT NULL,
	started_at timestamptz NOT NULL DEFAULT now(),
	finished_at timestamptz
);
CREATE INDEX brain_dream_started ON brain_dream (started_at DESC);
