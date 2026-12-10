-- I-271: the pipeline watcher's last reading of each signal (api/watch.ts). The healing pass writes
-- every signal's value, threshold and evidence; fired_at is when a crossing last fired the watcher,
-- so it fires at most once per signal and window. pipeline.health and the Dashboard read it.
CREATE TABLE watch_signal (
	name text PRIMARY KEY,
	position integer NOT NULL,
	value double precision,
	threshold double precision NOT NULL,
	crossed boolean NOT NULL,
	evidence text NOT NULL,
	measured_at timestamptz NOT NULL,
	fired_at timestamptz
);
