-- I-174: a resource's summary is an overview (one or two paragraphs) and then its key points, so it
-- may be longer than the bullets alone were; the description stays a glance of three sentences.
ALTER TABLE resource DROP CONSTRAINT resource_summary_check;
ALTER TABLE resource ADD CONSTRAINT resource_summary_check CHECK (length(summary) <= 6000);
