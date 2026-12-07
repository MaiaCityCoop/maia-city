-- I-69: every gate belongs to one Skill (Security, Delivery, Coding, Intent, Interface, avenMAIA).
-- A grouping, not part of the gate's versioned definition: setting it changes no def_hash.
ALTER TABLE gate ADD COLUMN skill text
  CHECK (skill IS NULL OR skill IN ('Security', 'Delivery', 'Coding', 'Intent', 'Interface', 'avenMAIA'));
