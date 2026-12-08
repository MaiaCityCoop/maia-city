// I-133: what Maia City sells, as code. billing.sync makes Polar match this file; nothing is
// edited in Polar's dashboard. Each product carries metadata.maia_key = key.
export const CITIZEN = 'maia-citizen';

export const PRODUCTS = [
	{
		key: CITIZEN,
		name: 'Maia Citizen',
		description: 'Citizenship of Maia City, billed monthly.',
		/** In cents, tax included. */
		amount: 3000,
		currency: 'eur',
		interval: 'month'
	}
] as const;

/** What Polar reports to next's /webhooks/polar. */
export const WEBHOOK_EVENTS = [
	'customer.state_changed',
	'subscription.updated',
	'subscription.revoked',
	'order.paid'
] as const;

/** A citizen is someone whose subscription is running. */
export const CITIZEN_STATUSES = ['active', 'trialing'];
export const isCitizen = (status: string | null | undefined) =>
	CITIZEN_STATUSES.includes(status ?? '');
