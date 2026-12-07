-- Which agent wrote a trace record (the OAuth client), beside the account (actor).
ALTER TABLE trace ADD COLUMN agent text CHECK (length(agent) <= 200);
