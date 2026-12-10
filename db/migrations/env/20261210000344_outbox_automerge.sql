-- I-251: the outbox also carries live's switch of a PR's auto-merge (GitHub's write, GitHub's budget).
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_kind_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_kind_check
	CHECK (kind IN ('check', 'dispatch', 'fire', 'automerge'));
