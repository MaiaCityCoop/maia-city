-- I-49: an intent that waits for a person's decision carries the question, so its card says so
-- and workers leave it alone. Set by intent.ask, cleared by intent.decide.
ALTER TABLE intent ADD COLUMN needs_decision text;
