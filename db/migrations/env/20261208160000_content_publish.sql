-- I-128 Content 3: publishing through Zernio. Builds on Content 1's content_post (I-126).
-- A published post points at the resource that holds its live URL.
ALTER TABLE content_post ADD COLUMN resource_id uuid REFERENCES resource (id);

-- Zernio's webhook events by their stable id: a redelivered event changes nothing twice.
CREATE TABLE content_zernio_event (
  id          text PRIMARY KEY,
  event       text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
