# Speed never trades against safety

A faster pipeline that lets more through is not faster, it is weaker (I-302).

- A speed or cost optimization of the pipeline never removes, skips, loosens or reuses a check on a guess. It proves the same coverage with less work, or it is not done.
- Only an exact equality (same gate version, same inputs or the same tree) may stand in for a run. Security gates run on every PR; only an identical tree stands in for them.
- Main and next measure every active gate, whatever a PR's run measured.
- Loosening or retiring a gate is a person's decision at signing (I-272).
