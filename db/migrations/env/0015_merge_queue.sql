-- I-59: when GitHub's merge queue is testing an intent's PR. Set and cleared by the gate runner
-- (state.queue); landing on main clears it too.
ALTER TABLE intent ADD COLUMN queued_at timestamptz;
