-- I-14: a gate change belongs to an intent and takes effect when its PR merges. def_hash is the
-- proposed version, NULL a retirement. prev_* keep what the judge replaced, to undo a red merge.
CREATE TABLE gate_change (
  intent_id uuid NOT NULL,
  gate_id uuid NOT NULL,
  def_hash text,
  proposed_by text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  applied_at timestamptz,
  prev_def_hash text,
  prev_state text,
  PRIMARY KEY (intent_id, gate_id)
);
