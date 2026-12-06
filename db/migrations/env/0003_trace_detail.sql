-- Trace records get a short Markdown body: the context, what happened, what it means next.
ALTER TABLE trace ADD COLUMN detail text NOT NULL DEFAULT '' CHECK (length(detail) <= 4000);
