-- I-144: a todo no longer needed is closed with a reason, never left open or deleted once its
-- intent is built. A dropped todo is done; the reason says why it was not.
ALTER TABLE todo ADD COLUMN dropped text CHECK (length(dropped) BETWEEN 1 AND 200);
ALTER TABLE todo ADD CONSTRAINT todo_dropped_is_done CHECK (dropped IS NULL OR done);
