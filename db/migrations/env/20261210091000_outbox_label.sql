-- I-259: the outbox also carries live's labels on PRs (needs-fixing wakes a worker; GitHub's budget).
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_kind_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_kind_check
	CHECK (kind IN ('check', 'dispatch', 'fire', 'automerge', 'heal', 'label'));
