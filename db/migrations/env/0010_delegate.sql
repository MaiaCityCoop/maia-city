-- I-12: an intent can be delegated to an agent kind (today 'claude'): avenMAIA or an admin
-- marks it, the master Claude session dispatches it to a sub session, which claims it (I-8).
ALTER TABLE intent ADD COLUMN delegate_to text CHECK (delegate_to IN ('claude'));
ALTER TABLE intent ADD COLUMN delegated_at timestamptz;
