-- I-379: a gate whose active version is not main's committed file is named on every main push.
-- The runner 'divergence' is not executed by CI: main's push job compares each planned gate's
-- locked source with main's file and reports the names that differ.
ALTER TABLE gate DROP CONSTRAINT IF EXISTS gate_runner_check;
ALTER TABLE gate ADD CONSTRAINT gate_runner_check
  CHECK (runner IN ('test', 'proof', 'metric', 'review', 'manual', 'duration', 'runtime', 'divergence'));
ALTER TABLE gate_def DROP CONSTRAINT IF EXISTS gate_def_runner_check;
ALTER TABLE gate_def ADD CONSTRAINT gate_def_runner_check
  CHECK (runner IN ('test', 'proof', 'metric', 'review', 'manual', 'duration', 'runtime', 'divergence'));
