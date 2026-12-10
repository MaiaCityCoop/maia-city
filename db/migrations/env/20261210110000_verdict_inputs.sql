-- I-239: a verdict is derived data of (def_hash, input hash). A push run records what each gate's
-- run read (its manifest: workspace paths, see scripts/gate-inputs.ts) and the hash of their
-- contents; a later run with the same hash for the same gate version reuses the verdict.
ALTER TABLE verdict ADD COLUMN input_hash text;
CREATE INDEX verdict_inputs_idx ON verdict (gate_id, def_hash, input_hash, at DESC)
  WHERE input_hash IS NOT NULL;

-- The manifest behind each recorded input hash, kept once per gate version.
CREATE TABLE verdict_input (
  gate_id    uuid NOT NULL REFERENCES gate (id),
  def_hash   text NOT NULL,
  input_hash text NOT NULL,
  files      jsonb NOT NULL,
  at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (gate_id, def_hash, input_hash)
);
