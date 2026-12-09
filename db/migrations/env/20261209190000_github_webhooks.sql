-- I-220: GitHub tells us when a PR changes; we no longer ask every 30 s per open board.
-- pr_facts: what each open PR waits on (conflict, review, queue, checks), written by the signed
-- webhook and by the reconcile pass's fallback refresh; the board follows it as a live query.
CREATE TABLE pr_facts (
	pr_number integer PRIMARY KEY,
	head_sha text,
	facts jsonb NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pr_facts_head ON pr_facts (head_sha);

-- Each delivery once: GitHub retries with the same X-GitHub-Delivery id.
CREATE TABLE github_delivery (
	id text PRIMARY KEY,
	event text NOT NULL,
	received_at timestamptz NOT NULL DEFAULT now()
);
