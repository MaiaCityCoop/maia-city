-- I-67: a stage's wall time is a gate. The runner 'duration' is not executed by CI: the push job
-- reports how long its stage took, and the judge holds the median of the last five to the rule.
ALTER TABLE gate DROP CONSTRAINT IF EXISTS gate_runner_check;
ALTER TABLE gate ADD CONSTRAINT gate_runner_check
  CHECK (runner IN ('test', 'proof', 'metric', 'review', 'manual', 'duration'));
ALTER TABLE gate_def DROP CONSTRAINT IF EXISTS gate_def_runner_check;
ALTER TABLE gate_def ADD CONSTRAINT gate_def_runner_check
  CHECK (runner IN ('test', 'proof', 'metric', 'review', 'manual', 'duration'));
-- The window needs the order measurements arrived in, not only their timestamps.
ALTER TABLE measurement ADD COLUMN seq bigserial;
