-- I-68: CI passed on main for this commit and its git tree (asked of GitHub by the judge), so a
-- promotion with the same tree is not tested again. Written only by the judge (ci.passed).
CREATE TABLE ci_pass (
  commit_sha text PRIMARY KEY,
  tree_sha text NOT NULL,
  run_id text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ci_pass_tree ON ci_pass (tree_sha);
