-- I-267: billing's Polar writes and the brain's upkeep go through the one outbox, each adapter under
-- its own budget.
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_kind_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_kind_check
	CHECK (kind IN ('check', 'dispatch', 'fire', 'automerge', 'heal', 'label', 'mail', 'polar', 'upkeep'));
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_adapter_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_adapter_check
	CHECK (adapter IN ('github', 'claudeTasks', 'postmark', 'polar', 'brain'));
