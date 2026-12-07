-- I-88: intents (and gates) are not copied into resources. A reference points at the record's
-- own UUID. Every link to a copy is moved to the record it named, then the copies go; no
-- reference is lost. A check keeps new copies out.
INSERT INTO ref (from_id, rel, to_id, position, created_at)
SELECT r.from_id, r.rel, s.target_id, r.position, r.created_at
FROM ref r JOIN resource s ON s.id = r.to_id
WHERE s.target_id IS NOT NULL
ON CONFLICT DO NOTHING;
DELETE FROM ref r USING resource s WHERE s.id = r.to_id AND s.target_id IS NOT NULL;
DELETE FROM ref r USING resource s WHERE s.id = r.from_id AND s.target_id IS NOT NULL;
DELETE FROM resource WHERE target_id IS NOT NULL;
-- A link that only called itself an intent stays as a plain link.
UPDATE resource SET kind = 'other' WHERE kind = 'intent';
ALTER TABLE resource ADD CONSTRAINT resource_no_record_copy CHECK (target_id IS NULL AND kind <> 'intent');
