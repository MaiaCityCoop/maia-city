// I-267: the outbox's polar adapter. Every write the billing actor makes to Polar is one of these,
// recorded in the one outbox first (its key merges unsent duplicates) and sent under Polar's budget;
// one that fails waits with backoff and is sent again, so a Polar outage never takes citizenship away.
import { getPolar } from '../billing/polar';
import { sync } from './billing';
import { reconcile, writeCustomer } from './billing-events';
import { backfill, keepInvoices } from './billing-mirror';
import type { Q } from './brain-store';
import type { OpContext } from './registry';

export type PolarWrite =
	/** Products, our one webhook and the mirror, for a deployed commit (what billing-sync.yml did). */
	| { kind: 'polar'; op: 'sync'; commit: string | null }
	/** The hourly reconcile: the mirror, invoices and every customer's citizenship read again. */
	| { kind: 'polar'; op: 'reconcile' }
	/** One customer's state read again and written as citizenship (after a subscription event). */
	| { kind: 'polar'; op: 'customer'; user: string }
	/** One order's invoice generated or kept (after an order event). */
	| { kind: 'polar'; op: 'invoices'; order: string };

export async function polarWrite(ctx: OpContext, w: PolarWrite) {
	const polar = getPolar();
	if (!polar) throw new Error('no_polar');
	if (w.op === 'sync') {
		const done = await sync(ctx, polar);
		const q: Q = (sql, p) => ctx.db.query(sql, p) as never;
		return { ...done, mirrored: await backfill(q, polar) };
	}
	if (w.op === 'reconcile') return reconcile(ctx);
	if (w.op === 'customer') return writeCustomer(ctx, w.user);
	return keepInvoices(ctx, polar, [w.order]);
}
