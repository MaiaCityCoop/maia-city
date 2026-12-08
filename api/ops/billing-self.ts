// I-135 Billing 3, I-136 Billing 4: a person's own membership, self-served in our UI. Any
// signed-in person (role traveler) acts only on their own user id: the Polar customer's
// external_id is our user id (I-133's contract). Who is a citizen comes from this environment's
// billing_citizen table, written by the webhooks (I-134); these ops never write it. Polar is
// reached only through I-133's seam, so gates run against a fake and environments without a key
// answer billing_unavailable.
import * as z from 'zod';
import { config } from '../config';
import { getPolar } from '../billing/polar';
import { isCitizen } from '../billing/products';
import { defineOp, OpError, type OpContext } from './registry';

type Citizen = {
	subscription_id: string | null;
	product_key: string | null;
	status: string;
	current_period_end: string | Date | null;
	cancel_at_period_end: boolean;
};
type Product = {
	key: string;
	polar_id: string | null;
	name: string;
	amount: number;
	currency: string;
	interval: string;
};
/** What Polar says about a subscription, as much as the view shows. */
type Sub = {
	id: string;
	status: string;
	product_id: string;
	current_period_end: string;
	cancel_at_period_end: boolean;
};

const self = { role: 'traveler', mcp: false } as const;
const key = z.string().min(1).max(100);

const polar = () => {
	const p = getPolar();
	if (!p) throw new OpError(400, 'billing_unavailable');
	return p;
};

async function citizenRow(ctx: OpContext) {
	const [row] = await ctx.db.query<Citizen>(
		`SELECT subscription_id, product_key, status, current_period_end, cancel_at_period_end
		 FROM billing_citizen WHERE user_id = $1`,
		[ctx.user.id]
	);
	return row ?? null;
}

const products = (ctx: OpContext) =>
	ctx.db.query<Product>(
		`SELECT key, polar_id, name, amount, currency, interval FROM billing_product
		 WHERE NOT archived ORDER BY amount, key`
	);

async function productOf(ctx: OpContext, key: string) {
	const found = (await products(ctx)).find((p) => p.key === key && p.polar_id);
	if (!found) throw new OpError(404, 'not_found');
	return found;
}

/** The database hands timestamps back as dates; the view reads ISO strings. */
const iso = (t: string | Date | null) => (t instanceof Date ? t.toISOString() : t);

/** The person's membership: whether they are a citizen, their subscription, what they can buy. */
async function membership(ctx: OpContext, fresh?: Sub) {
	const [row, list] = await Promise.all([citizenRow(ctx), products(ctx)]);
	const byPolar = (id: string) => list.find((p) => p.polar_id === id);
	const product = fresh ? byPolar(fresh.product_id) : list.find((p) => p.key === row?.product_key);
	const sub = fresh
		? {
				id: fresh.id,
				status: fresh.status,
				current_period_end: fresh.current_period_end,
				cancel_at_period_end: fresh.cancel_at_period_end
			}
		: row?.subscription_id
			? { ...row, id: row.subscription_id }
			: null;
	return {
		citizen: isCitizen(sub?.status),
		subscription: sub && {
			id: sub.id,
			product_id: product?.key ?? null,
			product: product?.name ?? null,
			status: sub.status,
			amount: product?.amount ?? null,
			currency: product?.currency ?? null,
			interval: product?.interval ?? null,
			current_period_end: iso(sub.current_period_end),
			cancel_at_period_end: sub.cancel_at_period_end
		},
		products: list.map((p) => ({
			id: p.key,
			name: p.name,
			amount: p.amount,
			currency: p.currency,
			interval: p.interval
		}))
	};
}

/** The person's own subscription id; one they do not have cannot be changed. */
async function ownSubscription(ctx: OpContext) {
	const row = await citizenRow(ctx);
	if (!row?.subscription_id) throw new OpError(400, 'no_subscription');
	return row.subscription_id;
}

/** Polar answers 404 for a customer it has not seen yet: that person simply has nothing. */
async function orNothing<T>(call: Promise<T>, nothing: T): Promise<T> {
	try {
		return await call;
	} catch (e) {
		if ((e as { statusCode?: number }).statusCode === 404) return nothing;
		throw e;
	}
}

export const billingSelfOps = [
	defineOp({
		...self,
		name: 'billing.membership',
		kind: 'query',
		description:
			'Your membership in this environment: whether you are a citizen, your subscription (status, renewal date, cancelling at period end) and the plans you can choose.',
		input: z.object({}),
		run: (ctx) => membership(ctx)
	}),
	defineOp({
		...self,
		name: 'billing.payment_methods',
		kind: 'query',
		description: 'Your saved cards: brand, last four digits, expiry, and which is the default.',
		input: z.object({}),
		run: async (ctx) => {
			const page = await orNothing(polar().customers.listPaymentMethodsExternal(ctx.user.id), null);
			return {
				methods: (page?.items ?? []).map((m) => {
					const card = ('method_metadata' in m ? m.method_metadata : {}) as Partial<Card>;
					return {
						id: m.id,
						brand: card.brand ?? m.type,
						last4: card.last4 ?? null,
						exp_month: card.exp_month ?? null,
						exp_year: card.exp_year ?? null,
						default: 'is_default' in m ? m.is_default : false
					};
				})
			};
		}
	}),
	defineOp({
		...self,
		name: 'billing.orders',
		kind: 'query',
		description: 'What you have paid for, newest first, and whether an invoice can be downloaded.',
		input: z.object({}),
		run: async (ctx) => {
			const page = await polar().orders.list({
				external_customer_id: ctx.user.id,
				sorting: ['-created_at'],
				limit: 100
			});
			return {
				orders: page.items.map((o) => ({
					id: o.id,
					created_at: o.created_at,
					product: o.product?.name ?? o.description,
					amount: o.total_amount,
					currency: o.currency,
					status: o.status,
					invoice: o.is_invoice_generated
				}))
			};
		}
	}),
	defineOp({
		...self,
		name: 'billing.checkout',
		kind: 'mutation',
		description:
			"Start paying for a plan: a Polar checkout for you, returning to this app's game screen when paid. Refused while you are a citizen (change plan instead).",
		input: z.object({ product: key, origin: z.string().url() }),
		run: async (ctx, i) => {
			if (!config.isAllowedOrigin(i.origin, '/api/op/')) throw new OpError(400, 'bad_origin');
			const p = polar();
			if (isCitizen((await citizenRow(ctx))?.status)) throw new OpError(400, 'already_citizen');
			const product = await productOf(ctx, i.product);
			const checkout = await p.checkouts.create({
				products: [product.polar_id!],
				external_customer_id: ctx.user.id,
				customer_name: ctx.user.name,
				success_url: `${i.origin}/?v=game&checkout={CHECKOUT_ID}`
			});
			return { url: checkout.url };
		}
	}),
	defineOp({
		...self,
		name: 'billing.cancel',
		kind: 'mutation',
		description:
			'Cancel your subscription at the end of the period you paid for; you stay a citizen until then.',
		input: z.object({}),
		run: async (ctx) => {
			const sub = await polar().subscriptions.update(await ownSubscription(ctx), {
				cancel_at_period_end: true
			});
			return membership(ctx, sub);
		}
	}),
	defineOp({
		...self,
		name: 'billing.resume',
		kind: 'mutation',
		description: 'Keep your subscription after all: undo a cancel before the period ends.',
		input: z.object({}),
		run: async (ctx) => {
			const sub = await polar().subscriptions.update(await ownSubscription(ctx), {
				cancel_at_period_end: false
			});
			return membership(ctx, sub);
		}
	}),
	defineOp({
		...self,
		name: 'billing.change_plan',
		kind: 'mutation',
		description: 'Move your subscription to another plan.',
		input: z.object({ product: key }),
		run: async (ctx, i) => {
			const id = await ownSubscription(ctx);
			const product = await productOf(ctx, i.product);
			const sub = await polar().subscriptions.update(id, { product_id: product.polar_id! });
			return membership(ctx, sub);
		}
	}),
	defineOp({
		...self,
		name: 'billing.card_session',
		kind: 'mutation',
		description:
			"A short-lived Polar customer session for your own cards, made on the server; Polar's card form uses its token.",
		input: z.object({}),
		run: async (ctx) => {
			const s = await polar().customerSessions.create({ external_customer_id: ctx.user.id });
			return { token: s.token, expires_at: s.expires_at };
		}
	}),
	defineOp({
		...self,
		name: 'billing.invoice',
		kind: 'mutation',
		description: 'A download link for the invoice of one of your orders, or its receipt.',
		input: z.object({ order: z.string().min(1).max(100) }),
		run: async (ctx, i) => {
			const p = polar();
			const order = await orNothing(p.orders.get(i.order), null);
			if (order?.customer.external_id !== ctx.user.id) throw new OpError(404, 'not_found');
			const doc = order.is_invoice_generated
				? await p.orders.invoice(order.id)
				: await p.orders.receipt(order.id);
			return { url: doc.url };
		}
	}),
	defineOp({
		...self,
		name: 'game.hello',
		kind: 'query',
		description:
			"The citizens' game screen (I-136). Refused with not_citizen for anyone whose membership is not active or trialing.",
		input: z.object({}),
		run: async (ctx) => {
			if (!isCitizen((await citizenRow(ctx))?.status)) throw new OpError(403, 'not_citizen');
			return { hello: 'Hello Maia City', name: ctx.user.name };
		}
	})
];

type Card = { brand: string; last4: string; exp_month: number; exp_year: number };
