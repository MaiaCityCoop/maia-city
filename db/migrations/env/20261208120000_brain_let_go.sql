-- I-110: "no longer true" archives a memory without forgetting it: out of recall, kept by id.
ALTER TABLE brain_memory DROP CONSTRAINT brain_memory_archive_reason_check;
ALTER TABLE brain_memory ADD CONSTRAINT brain_memory_archive_reason_check
	CHECK (archive_reason IN ('decay', 'corrected', 'forgotten', 'let_go'));
