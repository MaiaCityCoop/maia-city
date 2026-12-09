-- I-222: the runtime invariant count on next is a gate. The runner 'runtime' is not executed by CI:
-- the next push job reads the count from /health after its smoke run and reports it.
ALTER TABLE gate DROP CONSTRAINT IF EXISTS gate_runner_check;
ALTER TABLE gate ADD CONSTRAINT gate_runner_check
  CHECK (runner IN ('test', 'proof', 'metric', 'review', 'manual', 'duration', 'runtime'));
ALTER TABLE gate_def DROP CONSTRAINT IF EXISTS gate_def_runner_check;
ALTER TABLE gate_def ADD CONSTRAINT gate_def_runner_check
  CHECK (runner IN ('test', 'proof', 'metric', 'review', 'manual', 'duration', 'runtime'));
