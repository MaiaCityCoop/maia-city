// G (I-135) Billing 3: membership is self-served in our UI, and only ever your own. Decided with
// Samuel on I-131: any signed-in person subscribes through a Polar checkout made for them (its
// customer's external id is their user id) and sees where their membership stands; a citizen
// cancels at the end of the period, keeps it after all or changes plan; what they paid for, with
// invoice or receipt, comes from Polar through our ops, never its portal. Cards are not managed in
// our UI at all (Samuel, 2026-12-08). Every op
// acts on the caller's own user id; another person's order is not found. Without Polar (live,
// PGlite) the Polar ops answer billing_unavailable while the membership still reads. The view has
// buttons only, is fetched when opened and reachable from the wait list. Polar is a fake here.
// I-146 tightens the checkout: citizenship is invite only, so it needs a verified email and an
// invite younger than 24 h, and the Polar customer is made by us from that email.
import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { ada, useBrain } from '../test/helpers/brain';
import * as b from '../src/lib/billing-view';

const { run, sql } = useBrain('billing-membership');
const tom = {
	...ada,
	id: 'u-tom',
	name: 'Tom',
	role: 'traveler',
	liveRole: 'traveler',
	agent: false
};
const eve = { ...tom, id: 'u-eve', name: 'Eve' };
const ORIGIN = 'https://next.maia.city';

/** The seam reads config, so it loads after useBrain has started the local environment. */
const setPolar = async (fake: unknown) =>
	(await import('../api/billing/polar')).setPolar(fake as never);

/** A fake Polar that records what it was asked and answers like the sandbox. */
async function fakePolar() {
	const calls: [string, ...unknown[]][] = [];
	const sub = (id: string, body: Record<string, unknown>) => ({
		id,
		status: 'active',
		product_id: (body.product_id as string) ?? 'polar-citizen',
		current_period_end: '2027-01-08T00:00:00Z',
		cancel_at_period_end: (body.cancel_at_period_end as boolean) ?? false
	});
	const orders: Record<string, object> = {
		'o-tom': { id: 'o-tom', customer: { external_id: 'u-tom' }, is_invoice_generated: true },
		'o-eve': { id: 'o-eve', customer: { external_id: 'u-eve' }, is_invoice_generated: false }
	};
	const fake = {
		customers: {
			getExternal: async (id: string) => {
				calls.push(['getExternal', id]);
				throw Object.assign(new Error('not found'), { statusCode: 404 });
			},
			create: async (body: object) => (calls.push(['customer', body]), { id: 'c-new' })
		},
		checkouts: {
			create: async (body: object) => (
				calls.push(['checkout', body]),
				{ url: 'https://sandbox/co/1' }
			)
		},
		subscriptions: {
			update: async (id: string, body: Record<string, unknown>) => (
				calls.push(['update', id, body]),
				sub(id, body)
			)
		},
		orders: {
			list: async (q: object) => (
				calls.push(['orders', q]),
				{
					items: [
						{
							id: 'o-tom',
							created_at: '2026-12-08T10:00:00Z',
							product: { name: 'Maia Citizen' },
							description: '',
							total_amount: 3000,
							currency: 'eur',
							status: 'paid',
							is_invoice_generated: true
						}
					]
				}
			),
			get: async (id: string) => {
				if (!orders[id]) throw Object.assign(new Error('not found'), { statusCode: 404 });
				return orders[id];
			},
			invoice: async (id: string) => ({ url: `https://sandbox/invoice/${id}` }),
			receipt: async (id: string) => ({ url: `https://sandbox/receipt/${id}` })
		}
	};
	await setPolar(fake);
	return calls;
}
afterEach(() => setPolar(null));

const seed = async () => {
	await sql(`DELETE FROM billing_citizen`);
	await sql(`DELETE FROM billing_product`);
	await sql(
		`INSERT INTO billing_product (key, polar_id, name, amount, currency, interval, archived) VALUES
		 ('maia-citizen', 'polar-citizen', 'Maia Citizen', 3000, 'eur', 'month', false),
		 ('maia-patron', 'polar-patron', 'Maia Patron', 9000, 'eur', 'month', false),
		 ('old-plan', 'polar-old', 'Old plan', 100, 'eur', 'month', true)`
	);
};
const citizen = (user: string, status = 'active', cancel = false) =>
	sql(
		`INSERT INTO billing_citizen (user_id, polar_customer_id, subscription_id, product_key, status,
		 current_period_end, cancel_at_period_end) VALUES ($1, 'c-1', $2, 'maia-citizen', $3, '2027-01-08', $4)`,
		[user, `sub-${user}`, status, cancel]
	);

test('a traveler sees their membership and the plans, without Polar', async () => {
	await seed();
	const m = await run('billing.membership', {}, tom);
	expect(m).toEqual({
		citizen: false,
		subscription: null,
		products: [
			{
				id: 'maia-citizen',
				name: 'Maia Citizen',
				amount: 3000,
				currency: 'eur',
				interval: 'month'
			},
			{ id: 'maia-patron', name: 'Maia Patron', amount: 9000, currency: 'eur', interval: 'month' }
		]
	});
	expect(b.standing(m)).toBe('Not a citizen yet.');
	expect(b.actions(m).map((a) => a.kind)).toEqual(['subscribe', 'subscribe']);
	for (const name of ['billing.orders', 'billing.cancel'])
		await expect(run(name, {}, tom)).rejects.toThrow(/billing_unavailable/);
});

test('subscribing makes a checkout for you alone, back to this app', async () => {
	await seed();
	const calls = await fakePolar();
	await expect(
		run('billing.checkout', { product: 'maia-citizen', origin: ORIGIN }, tom)
	).rejects.toThrow(/email_required/);
	const invitedTom = { ...tom, email: 'tom@example.org' };
	await expect(
		run('billing.checkout', { product: 'maia-citizen', origin: ORIGIN }, invitedTom)
	).rejects.toThrow(/no_invite/);
	await sql(`DELETE FROM onboarding_invite`);
	await sql(
		`INSERT INTO onboarding_invite (inviter_id, invitee_user_id) VALUES ('u-ada', 'u-tom')`
	);
	expect(
		await run('billing.checkout', { product: 'maia-citizen', origin: ORIGIN }, invitedTom)
	).toEqual({ url: 'https://sandbox/co/1' });
	expect(calls).toEqual([
		['getExternal', 'u-tom'],
		['customer', { email: 'tom@example.org', external_id: 'u-tom', name: 'Tom' }],
		[
			'checkout',
			{
				products: ['polar-citizen'],
				external_customer_id: 'u-tom',
				customer_name: 'Tom',
				success_url: `${ORIGIN}/?v=game&checkout={CHECKOUT_ID}`
			}
		]
	]);
	await expect(
		run('billing.checkout', { product: 'maia-citizen', origin: 'https://evil.example' }, invitedTom)
	).rejects.toThrow(/bad_origin/);
	await expect(
		run('billing.checkout', { product: 'old-plan', origin: ORIGIN }, invitedTom)
	).rejects.toThrow(/not_found/);
	await citizen('u-tom');
	await expect(
		run('billing.checkout', { product: 'maia-citizen', origin: ORIGIN }, invitedTom)
	).rejects.toThrow(/already_citizen/);
});

test('a citizen cancels at period end, keeps it, or changes plan: only their own', async () => {
	await seed();
	await citizen('u-tom');
	await citizen('u-eve');
	const calls = await fakePolar();
	const m = await run('billing.membership', {}, tom);
	expect(b.standing(m)).toBe('Citizen. Renews on 2027-01-08.');
	expect(b.actions(m).map((a) => a.kind)).toEqual(['cancel', 'change']);

	const cancelled = await run('billing.cancel', {}, tom);
	expect(cancelled.subscription.cancel_at_period_end).toBe(true);
	expect(b.standing(cancelled)).toBe('Citizen until 2027-01-08; it will not renew.');
	expect(b.actions(cancelled).map((a) => a.kind)).toEqual(['resume', 'change']);
	expect((await run('billing.resume', {}, tom)).subscription.cancel_at_period_end).toBe(false);
	const changed = await run('billing.change_plan', { product: 'maia-patron' }, tom);
	expect(changed.subscription.product).toBe('Maia Patron');
	expect(calls).toEqual([
		['update', 'sub-u-tom', { cancel_at_period_end: true }],
		['update', 'sub-u-tom', { cancel_at_period_end: false }],
		['update', 'sub-u-tom', { product_id: 'polar-patron' }]
	]);
	await sql(`DELETE FROM billing_citizen WHERE user_id = 'u-tom'`);
	await expect(run('billing.cancel', {}, tom)).rejects.toThrow(/no_subscription/);
});

test('payments and invoices are your own; another person’s order is not found', async () => {
	await seed();
	const calls = await fakePolar();
	const { orders } = await run('billing.orders', {}, tom);
	expect(b.orderLine(orders[0])).toBe('2026-12-08 · Maia Citizen · 30.00 EUR · paid');
	expect(calls).toContainEqual([
		'orders',
		{ external_customer_id: 'u-tom', sorting: ['-created_at'], limit: 100 }
	]);
	expect(await run('billing.invoice', { order: 'o-tom' }, tom)).toEqual({
		url: 'https://sandbox/invoice/o-tom'
	});
	expect(await run('billing.invoice', { order: 'o-eve' }, eve)).toEqual({
		url: 'https://sandbox/receipt/o-eve'
	});
	await expect(run('billing.invoice', { order: 'o-eve' }, tom)).rejects.toThrow(/not_found/);
	await expect(run('billing.invoice', { order: 'o-none' }, tom)).rejects.toThrow(/not_found/);
});

test('the view has buttons only, is its own chunk, and travelers reach it', () => {
	const view = readFileSync('src/lib/Membership.svelte', 'utf8');
	expect(view).not.toMatch(/<(input|textarea|select)\b|contenteditable|<iframe/);
	expect(view).not.toMatch(/customer_portal|polar\.sh/);
	// Samuel, 2026-12-08: no card management in our UI.
	expect(view).not.toMatch(/payment_method|card_session|Cards/);
	const used = [...view.matchAll(/op<[^>]*>\(\s*'([a-z_.]+)'/g)].map((m) => m[1]);
	expect([...new Set(used)].sort()).toEqual([
		'billing.cancel',
		'billing.change_plan',
		'billing.checkout',
		'billing.invoice',
		'billing.membership',
		'billing.orders',
		'billing.resume'
	]);
	const page = readFileSync('src/routes/+page.svelte', 'utf8');
	expect(page).toMatch(/import\('#lib\/Membership\.svelte'\)/);
	expect(page).not.toMatch(/import \w+ from '#lib\/Membership\.svelte'/);
	expect(page).toMatch(/<Waitlist\s+\{me\}\s+onMembership=\{\(\) => go\(\{ v: 'membership' \}\)\}/);
	expect(readFileSync('src/lib/Waitlist.svelte', 'utf8')).toMatch(
		/<button[^>]*onclick=\{onMembership\}>Become a citizen<\/button>/
	);
});
