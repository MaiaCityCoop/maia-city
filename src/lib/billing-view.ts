// I-135: what the Membership view shows and offers, apart from how it is drawn. The answers come
// from the billing.* self-serve ops; nothing here talks to Polar.

export type Plan = { id: string; name: string; amount: number; currency: string; interval: string };
export type Subscription = {
	id: string;
	product_id: string | null;
	product: string | null;
	status: string;
	amount: number | null;
	currency: string | null;
	interval: string | null;
	current_period_end: string | null;
	cancel_at_period_end: boolean;
};
export type Membership = {
	citizen: boolean;
	subscription: Subscription | null;
	products: Plan[];
};
export type Card = {
	id: string;
	brand: string;
	last4: string | null;
	exp_month: number | null;
	exp_year: number | null;
	default: boolean;
};
export type Order = {
	id: string;
	created_at: string;
	product: string;
	amount: number;
	currency: string;
	status: string;
	invoice: boolean;
};

/** 3000 eur -> "30.00 EUR"; with an interval, "30.00 EUR a month". */
export function money(cents: number, currency: string, interval?: string | null) {
	const price = `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
	return interval ? `${price} a ${interval}` : price;
}

const day = (iso: string) => iso.slice(0, 10);

/** One line on where the membership stands. */
export function standing(m: Membership): string {
	const s = m.subscription;
	if (!s) return 'Not a citizen yet.';
	const end = s.current_period_end ? day(s.current_period_end) : null;
	if (m.citizen && s.cancel_at_period_end)
		return end ? `Citizen until ${end}; it will not renew.` : 'Citizen; it will not renew.';
	if (m.citizen) return end ? `Citizen. Renews on ${end}.` : 'Citizen.';
	if (s.status === 'past_due') return 'Payment failed: your card needs attention.';
	return `Not a citizen (subscription ${s.status.replace(/_/g, ' ')}).`;
}

/** The buttons the membership offers now, in the order they are drawn. */
export type Action =
	| { kind: 'subscribe'; plan: Plan }
	| { kind: 'cancel' }
	| { kind: 'resume' }
	| { kind: 'change'; plan: Plan };
export function actions(m: Membership): Action[] {
	const s = m.subscription;
	if (!m.citizen) return m.products.map((plan) => ({ kind: 'subscribe' as const, plan }));
	const others = m.products
		.filter((p) => p.id !== s?.product_id)
		.map((plan) => ({ kind: 'change' as const, plan }));
	return [
		s?.cancel_at_period_end ? { kind: 'resume' as const } : { kind: 'cancel' as const },
		...others
	];
}

/** "Visa ending 4242, 12/2030". */
export function cardLine(c: Card) {
	const brand = c.brand.charAt(0).toUpperCase() + c.brand.slice(1);
	const end = c.last4 ? ` ending ${c.last4}` : '';
	const exp =
		c.exp_month && c.exp_year ? `, ${String(c.exp_month).padStart(2, '0')}/${c.exp_year}` : '';
	return `${brand}${end}${exp}`;
}

/** "2026-12-08 · Maia Citizen · 30.00 EUR · paid". */
export const orderLine = (o: Order) =>
	`${day(o.created_at)} · ${o.product} · ${money(o.amount, o.currency)} · ${o.status.replace(/_/g, ' ')}`;
