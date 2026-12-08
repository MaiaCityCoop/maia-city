// I-134 Billing 2: Polar's webhooks keep citizenship in sync, and a reconcile heals what they
// missed. Citizenship is always recomputed from Polar's customer state, never from an event's
// verb: an event only says which customer to look at again. Contract: billing-contract.md (I-133).
// I-150: every event is also kept raw in billing_event and mirrored (billing-mirror.ts), and the
// reconcile re-reads Polar's lists so the mirror heals as citizenship does.
import { getPolar } from '../billing/polar';
import {
	citizenshipOf,
	RELEVANT,
	verifyWebhook,
	type CustomerState,
	type WebhookHeaders
} from '../billing/polar-events';
import { CITIZEN } from '../billing/products';
import { webhookSecret } from './billing';
import { backfill, keepInvoices, mirrorEvent } from './billing-mirror';
import { tx, type Q } from './brain-store';
import { defineOp, OpError, type OpContext } from './registry';
import * as z from 'zod';

/** The fields citizenship needs, from Polar's customer state (SDK and webhook alike, snake_case). */
type PolarState = {
	id: string;
	external_id?: string | null;
	active_subscriptions?: {
		id: string;
		status: string;
		product_id: string;
		current_period_end?: string | null;
		cancel_at_period_end?: boolean;
	}[];
};

export const toState = (s: PolarState): CustomerState => ({
	id: s.id,
	external_id: s.external_id ?? null,
	active_subscriptions: (s.active_subscriptions ?? []).map((a) => ({
		id: a.id,
		status: a.status,
		product_id: a.product_id,
		current_period_end: a.current_period_end ?? null,
		cancel_at_period_end: a.cancel_at_period_end ?? false
	}))
});

/** The citizen product's Polar id, as billing.sync recorded it; null before the first sync. */
const citizenProduct = async (q: Q) =>
	(
		await q<{ polar_id: string | null }>('SELECT polar_id FROM billing_product WHERE key = $1', [
			CITIZEN
		])
	)[0]?.polar_id ?? null;

/** Writes one user's citizenship from their customer state. Returns whether they are a citizen. */
export async function applyState(q: Q, state: CustomerState, now = new Date()) {
	if (!state.external_id) return null;
	const product = await citizenProduct(q);
	const c = citizenshipOf(state, product ?? '', now);
	await q(
		`INSERT INTO billing_citizen (user_id, polar_customer_id, subscription_id, product_key, status,
		   current_period_end, cancel_at_period_end, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, now())
		 ON CONFLICT (user_id) DO UPDATE SET polar_customer_id = $2, subscription_id = $3,
		   product_key = $4, status = $5, current_period_end = $6, cancel_at_period_end = $7,
		   updated_at = now()`,
		[
			state.external_id,
			state.id,
			c.subscription_id,
			c.citizen ? CITIZEN : null,
			c.status,
			c.current_period_end,
			c.cancel_at_period_end
		]
	);
	return c.citizen;
}

/** The customer's state now: Polar is asked, so a late or out-of-order event cannot mislead. */
async function stateOf(externalId: string): Promise<CustomerState | null> {
	const polar = getPolar();
	if (!polar) return null;
	try {
		return toState((await polar.customers.getStateExternal(externalId)) as PolarState);
	} catch (e) {
		// A customer this organisation does not know holds nothing (I-150: a new sandbox org).
		if ((e as { statusCode?: number }).statusCode !== 404) throw e;
		return { id: '', external_id: externalId, active_subscriptions: [] };
	}
}

type Event = { type?: string; data?: Record<string, unknown> };

/** Which user an event is about: the state's external_id, or the subscription's customer's. */
const userOf = (e: Event) => {
	const d = e.data ?? {};
	if (e.type === 'customer.state_changed') return (d.external_id as string | null) ?? null;
	return ((d.customer as { external_id?: string | null } | undefined)?.external_id ?? null) as
		string | null;
};

/**
 * One webhook: verified on the raw body first (401 otherwise, nothing read), then kept raw and
 * mirrored once per webhook-id (I-150). For citizenship, customer.state_changed carries the state
 * itself and a subscription event makes us ask Polar for the customer's state; every other event
 * leaves citizenship as it is.
 */
export async function handleWebhook(
	ctx: OpContext,
	h: WebhookHeaders,
	raw: string,
	now = new Date()
) {
	const secret = await webhookSecret(ctx);
	if (!secret || !verifyWebhook(secret, h, raw, Math.floor(now.getTime() / 1000)))
		return { status: 401 as const, body: { error: 'bad_signature' } };
	const event = JSON.parse(raw) as Event;
	const type = event.type ?? 'unknown';
	const relevant = RELEVANT.test(type);
	const user = userOf(event);
	const state = !relevant
		? null
		: type === 'customer.state_changed'
			? toState(event.data as unknown as PolarState)
			: user
				? await stateOf(user)
				: null;
	const body = await tx(ctx, async (q) => {
		const [claimed] = await q(
			`INSERT INTO billing_event (webhook_id, type, user_id, payload) VALUES ($1, $2, $3, $4)
			 ON CONFLICT DO NOTHING RETURNING webhook_id`,
			[h.id, type, user, raw]
		);
		if (!claimed) return { applied: false, duplicate: true };
		await mirrorEvent(q, type, event.data);
		if (!relevant) return { applied: false };
		const citizen = state ? await applyState(q, state, now) : null;
		return { applied: state !== null, citizen };
	});
	// An order's invoice is generated or kept once the event is stored (I-150); a failure here is
	// healed by the reconcile and never fails the delivery.
	const polar = getPolar();
	const order = event.data?.id;
	if (polar && !('duplicate' in body) && type.startsWith('order.') && typeof order === 'string')
		await keepInvoices(ctx, polar, [order]);
	return { status: 200 as const, body };
}

/**
 * Heals missed events: Polar's lists are read again into the mirror (I-150), then every customer
 * Polar knows, and every user we hold a row for, is read again and written from Polar's state.
 * Without Polar (live, CI) it does nothing.
 */
export async function reconcile(ctx: OpContext, now = new Date(), o: { hourly?: boolean } = {}) {
	const polar = getPolar();
	if (!polar) return { checked: 0, citizens: 0, skipped: 'no_polar' };
	// The public schedule route runs at most once an hour, whoever calls it (it reads every customer).
	if (o.hourly) {
		const hour = `reconcile:${now.toISOString().slice(0, 13)}`;
		const [claimed] = await ctx.db.query(
			`INSERT INTO billing_event (webhook_id, type) VALUES ($1, 'reconcile')
			 ON CONFLICT DO NOTHING RETURNING webhook_id`,
			[hour]
		);
		if (!claimed) return { checked: 0, citizens: 0, skipped: 'ran_this_hour' };
	}
	const q: Q = (sql, p) => ctx.db.query(sql, p) as never;
	const mirrored = await backfill(q, polar);
	const invoices = await keepInvoices(ctx, polar);
	const users = new Set(
		(
			await ctx.db.query<{ user_id: string }>(
				`SELECT user_id FROM billing_citizen
				 UNION SELECT external_id FROM billing_customer WHERE external_id IS NOT NULL`
			)
		).map((r) => r.user_id)
	);
	let citizens = 0;
	let failed = 0;
	for (const user of users) {
		// A read that fails changes nothing: a network error must never take citizenship away.
		const state = await stateOf(user).catch(() => null);
		if (!state) {
			failed++;
			continue;
		}
		if (await tx(ctx, (q) => applyState(q, state, now))) citizens++;
	}
	return { checked: users.size, citizens, failed, mirrored, invoices };
}

export const billingEventOps = [
	defineOp({
		name: 'billing.reconcile',
		kind: 'mutation',
		role: 'admin',
		mcp: true,
		description:
			"Read every Polar customer's state again and write citizenship from it, healing missed webhooks. Citizen means an active or trialing subscription to the citizen product, kept until the end of a period cancelled at its end. Next only; elsewhere it does nothing. Returns { checked, citizens }.",
		input: z.object({}),
		run: (ctx) => reconcile(ctx)
	}),
	defineOp({
		name: 'billing.backfill',
		kind: 'mutation',
		role: 'ci',
		mcp: false,
		description:
			"After billing.sync (I-150): read Polar's customers, products, subscriptions, orders and benefit grants into the mirror and write citizenship from Polar's state. Counts only.",
		input: z.object({}),
		run: (ctx) => {
			if (!getPolar()) throw new OpError(400, 'billing_unavailable');
			return reconcile(ctx);
		}
	})
];
