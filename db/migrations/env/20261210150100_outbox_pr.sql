-- I-299: live opens an intent's PR itself (intent.pr), a 'pr' write through the GitHub adapter.
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_kind_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_kind_check CHECK (kind IN
	('check', 'dispatch', 'fire', 'automerge', 'heal', 'label', 'mail', 'publish', 'read', 'reschedule',
	 'cancel', 'link', 'polar', 'upkeep', 'pr'));
