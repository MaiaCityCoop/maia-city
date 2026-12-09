-- I-250: the outbox also carries fires of the cloud worker's scheduled task (its run API), counted
-- against their own budget; the table keeps its name, as GitHub's writes are still most of it.
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_kind_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_kind_check
	CHECK (kind IN ('check', 'dispatch', 'fire'));
