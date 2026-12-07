-- I-10: records written in one transaction share `at` (now() is the transaction's start),
-- so ordering by `at` alone is arbitrary. `seq` follows insertion order and breaks ties,
-- which also keeps live queries deterministic.
ALTER TABLE trace ADD COLUMN seq bigint GENERATED ALWAYS AS IDENTITY;
