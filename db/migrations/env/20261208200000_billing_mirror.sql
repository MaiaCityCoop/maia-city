-- I-150 Billing 5: our database mirrors Polar. Every webhook is kept raw (payload) beside its
-- webhook-id; customers, subscriptions, orders and benefit grants are mirrored, each row with the
-- entity as Polar sent it (data) and its modified_at, so an older event arriving late changes
-- nothing. The frontend reads these tables; Polar is asked only to write and to reconcile.
-- An order's invoice PDF is fetched from Polar once and kept in our blob store (invoice_blob):
-- downloads are served from us, never from a Polar link (Samuel, 2026-12-08).
ALTER TABLE billing_event ADD COLUMN payload jsonb;

ALTER TABLE billing_product ADD COLUMN modified_at timestamptz;
ALTER TABLE billing_product ADD COLUMN data jsonb;

CREATE TABLE billing_customer (
	polar_id text PRIMARY KEY,
	external_id text,
	email text,
	name text,
	deleted boolean NOT NULL DEFAULT false,
	created_at timestamptz,
	modified_at timestamptz,
	data jsonb NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX billing_customer_external ON billing_customer (external_id);

CREATE TABLE billing_subscription (
	polar_id text PRIMARY KEY,
	polar_customer_id text,
	user_id text,
	product_id text,
	status text,
	amount int,
	currency text,
	recurring_interval text,
	current_period_start timestamptz,
	current_period_end timestamptz,
	cancel_at_period_end boolean NOT NULL DEFAULT false,
	canceled_at timestamptz,
	ended_at timestamptz,
	created_at timestamptz,
	modified_at timestamptz,
	data jsonb NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX billing_subscription_user ON billing_subscription (user_id);

CREATE TABLE billing_order (
	polar_id text PRIMARY KEY,
	polar_customer_id text,
	user_id text,
	subscription_id text,
	product_id text,
	product_name text,
	status text,
	paid boolean NOT NULL DEFAULT false,
	total_amount int,
	refunded_amount int,
	currency text,
	billing_reason text,
	invoice_number text,
	is_invoice_generated boolean NOT NULL DEFAULT false,
	invoice_blob text,
	created_at timestamptz,
	modified_at timestamptz,
	data jsonb NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX billing_order_user ON billing_order (user_id, created_at);

CREATE TABLE billing_benefit_grant (
	polar_id text PRIMARY KEY,
	polar_customer_id text,
	user_id text,
	benefit_id text,
	subscription_id text,
	order_id text,
	is_granted boolean NOT NULL DEFAULT false,
	is_revoked boolean NOT NULL DEFAULT false,
	granted_at timestamptz,
	revoked_at timestamptz,
	created_at timestamptz,
	modified_at timestamptz,
	data jsonb NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX billing_benefit_grant_user ON billing_benefit_grant (user_id);
