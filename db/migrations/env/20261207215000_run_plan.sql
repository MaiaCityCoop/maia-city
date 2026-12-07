-- I-76: the plan the judge handed a gate run, pinned to its run id. Every later call of that run
-- (the report job's gate.plan, gate.reuse, gate.finish) is held to exactly this plan, so a gate
-- activated by a merge while the run measured is not demanded from it.
CREATE TABLE run_plan (
  run_id text PRIMARY KEY,
  commit_sha text NOT NULL,
  ref text NOT NULL,
  plan jsonb NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
