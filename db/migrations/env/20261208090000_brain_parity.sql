-- I-112 Brain parity: the memory asks, the opt-in jobs can run, a handoff can be removed and a
-- belief corrected.

-- Questions the brain asks the agent. The words of an answer are kept here whatever the verdict.
CREATE TABLE brain_question (
	id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	kind text NOT NULL CHECK (kind IN ('impact', 'lesson', 'fact', 'reaffirm')),
	target_id uuid NOT NULL,
	prompt text NOT NULL,
	surfaced int NOT NULL DEFAULT 0,
	created_at timestamptz NOT NULL DEFAULT now(),
	expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
	answered_at timestamptz,
	verdict text,
	answer text,
	agent text,
	person text
);
CREATE UNIQUE INDEX brain_question_open ON brain_question (kind, target_id) WHERE answered_at IS NULL;
CREATE INDEX brain_question_target ON brain_question (target_id);

-- A handoff can be taken down: removed ones are found by nothing.
ALTER TABLE brain_handoff DROP CONSTRAINT brain_handoff_status_check;
ALTER TABLE brain_handoff ADD CONSTRAINT brain_handoff_status_check
	CHECK (status IN ('active', 'superseded', 'retired', 'removed'));

-- A corrected belief names the belief that replaced it.
ALTER TABLE brain_belief ADD COLUMN superseded_by uuid REFERENCES brain_belief (id);

-- What one model call costs a job, and when each job last ran.
ALTER TABLE brain_job ADD COLUMN cents_per_call int NOT NULL DEFAULT 1 CHECK (cents_per_call > 0);
ALTER TABLE brain_job ADD COLUMN last_run_at timestamptz;
