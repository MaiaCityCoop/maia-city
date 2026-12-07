-- The commit an intent's PR landed as on main (I-9): next and live are matched against it.
ALTER TABLE intent ADD COLUMN merge_sha text CHECK (merge_sha ~ '^[0-9a-f]{40}$');
