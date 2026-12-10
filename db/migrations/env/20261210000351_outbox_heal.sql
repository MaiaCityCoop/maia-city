-- I-252: the outbox also carries the healing pass's actions (GitHub's writes, GitHub's budget).
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_kind_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_kind_check
	CHECK (kind IN ('check', 'dispatch', 'fire', 'automerge', 'heal'));
