-- I-232: the images an admin sent with a message to avenMAIA, as { artifact, hash, content_type }.
-- The bytes are a blob and each image an artifact (kind image); the row only names them.
ALTER TABLE maia_message ADD COLUMN IF NOT EXISTS images jsonb NOT NULL DEFAULT '[]';
