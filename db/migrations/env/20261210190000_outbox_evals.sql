-- I-223: live plays the rule evals, one 'play' write at a time through the outbox's evals adapter.
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_kind_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_kind_check CHECK (kind IN
	('check', 'dispatch', 'fire', 'automerge', 'heal', 'label', 'mail', 'publish', 'read', 'reschedule',
	 'cancel', 'link', 'polar', 'upkeep', 'pr', 'play'));
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_adapter_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_adapter_check
	CHECK (adapter IN ('github', 'claudeTasks', 'postmark', 'zernio', 'stories', 'polar', 'brain', 'evals'));
