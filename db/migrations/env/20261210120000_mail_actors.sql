-- I-262: mail runs on actors. Every outbound mail is an instance of its flow's actor (kind
-- mail.<flow>, key the mail's id): its state (waiting, sending, sent, delivered, opened, clicked,
-- bounced, spam, unsubscribed, failed) lives only there. mail_message keeps the stored copy;
-- its status is an inbound mail's alone (received).

-- Sending is an effect through the postmark adapter, a row of the one outbox.
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_kind_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_kind_check
	CHECK (kind IN ('check', 'dispatch', 'fire', 'automerge', 'heal', 'label', 'mail'));
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_adapter_check;
ALTER TABLE forge_outbox ADD CONSTRAINT forge_outbox_adapter_check
	CHECK (adapter IN ('github', 'claudeTasks', 'postmark'));

-- The mails sent before: each becomes its flow's actor instance, in the state its status held.
INSERT INTO actor (kind, key, state, data, created_at, updated_at)
SELECT 'mail.' || flow, id::text, CASE status WHEN 'local' THEN 'sent' ELSE status END,
       jsonb_build_object('postmark_id', postmark_id), created_at, updated_at
FROM mail_message WHERE direction = 'out' AND flow IS NOT NULL
ON CONFLICT (kind, key) DO NOTHING;

ALTER TABLE mail_message ALTER COLUMN status DROP NOT NULL;
UPDATE mail_message SET status = NULL WHERE direction = 'out';
ALTER TABLE mail_message ADD CONSTRAINT mail_message_status_inbound
	CHECK ((direction = 'in') = (status IS NOT NULL));
