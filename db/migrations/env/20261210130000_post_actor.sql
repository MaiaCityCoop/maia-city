-- I-264: a post's life at Zernio is a post actor's state (slice 4 of I-258). content_post keeps the
-- person's part (draft, review, approved, dropped); from approval on, the actor (kind post, key the
-- post id) holds scheduled, publishing, posted or failed, with Zernio's id, the URL and the error in
-- its data. Zernio's writes and a post's link go through the one outbox.
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_kind_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_kind_check CHECK (kind IN
	('check', 'dispatch', 'fire', 'automerge', 'heal', 'label', 'mail', 'publish', 'read', 'reschedule', 'cancel', 'link'));
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_adapter_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_adapter_check
	CHECK (adapter IN ('github', 'claudeTasks', 'postmark', 'zernio', 'stories'));

-- Once: every post Zernio has becomes its actor, and an unsettled one gets its tick now.
INSERT INTO actor (kind, key, state, data)
SELECT 'post', id::text, state,
	jsonb_build_object('external_id', external_id, 'url', url, 'error', error,
		'sending', false, 'ticking', state IN ('scheduled', 'publishing'))
FROM content_post WHERE state IN ('scheduled', 'publishing', 'posted', 'failed')
ON CONFLICT (kind, key) DO NOTHING;
INSERT INTO actor_message (kind, key, type, payload)
SELECT 'post', id::text, 'tick', '{}'::jsonb FROM content_post
WHERE state IN ('scheduled', 'publishing');
UPDATE actor_message SET correlation = id WHERE kind = 'post' AND correlation IS NULL;
UPDATE content_post SET state = 'approved'
WHERE state IN ('scheduled', 'publishing', 'posted', 'failed');

ALTER TABLE content_post DROP COLUMN external_id;
ALTER TABLE content_post DROP COLUMN url;
ALTER TABLE content_post DROP COLUMN error;
-- A webhook finds its post by Zernio's id.
CREATE INDEX actor_post_external ON actor ((data->>'external_id')) WHERE kind = 'post';
