-- I-54: images from Claude sessions (pasted, screenshots) land on their intent as resources of
-- their own kind, so the board can show them apart from other files.
ALTER TABLE resource DROP CONSTRAINT IF EXISTS resource_kind_check;
ALTER TABLE resource ADD CONSTRAINT resource_kind_check CHECK (kind IN
  ('paper', 'article', 'doc', 'issue', 'pr', 'commit', 'branch', 'file', 'path', 'design', 'code',
   'video', 'image', 'intent', 'other'));
