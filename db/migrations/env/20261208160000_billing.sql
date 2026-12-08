-- I-133 Billing 1. Citizenship is per environment: each reads its own table.
CREATE TABLE billing_product (
	key text PRIMARY KEY,
	polar_id text NOT NULL,
	name text NOT NULL,
	amount int NOT NULL,
	currency text NOT NULL,
	interval text NOT NULL,
	archived boolean NOT NULL DEFAULT false,
	updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE billing_citizen (
	user_id text PRIMARY KEY,
	polar_customer_id text,
	subscription_id text,
	product_key text,
	status text NOT NULL,
	current_period_end timestamptz,
	cancel_at_period_end boolean NOT NULL DEFAULT false,
	updated_at timestamptz NOT NULL DEFAULT now()
);

-- Polar's webhook as registered, with the secret it returned. It never leaves this database.
CREATE TABLE billing_webhook (
	url text PRIMARY KEY,
	polar_id text NOT NULL,
	secret text NOT NULL,
	events jsonb NOT NULL DEFAULT '[]',
	updated_at timestamptz NOT NULL DEFAULT now()
);
