-- I-287: the cloud worker task a fire went to; each task keeps its own budget of starts an hour.
ALTER TABLE forge_outbox ADD COLUMN task text;
