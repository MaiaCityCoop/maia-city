-- I-325: the outbox keeps no list of its kinds or adapters. Each adapter declares its kinds in its
-- own file under api/outbox/, and the engine derives a row's adapter from its kind, so a new kind
-- needs no migration and two intents adding kinds no longer both rewrite these lists.
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_kind_check;
ALTER TABLE forge_outbox DROP CONSTRAINT forge_outbox_adapter_check;
