-- I-266: the pipeline actor's survey goes through the one outbox (the github adapter); its answer
-- comes back to the actor, which plans the heals.
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_kind_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_kind_check CHECK (kind IN
	('check', 'dispatch', 'fire', 'automerge', 'heal', 'label', 'mail', 'publish', 'read', 'reschedule',
	 'cancel', 'link', 'polar', 'upkeep', 'pr', 'survey'));
