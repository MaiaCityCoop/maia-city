// The outbox's Polar adapter (I-267): billing's only way out (sync, reconcile, a customer's state,
// invoices), made by the billing actor and sent with the context.
import { polarReady } from '../ops/billing';
import type { PolarWrite } from '../ops/billing-events';
import { adapter } from './adapter';

export const polar = adapter<PolarWrite>({
	budget: { perMinute: 30, perHour: 600 },
	reachable: polarReady,
	kinds: {
		polar: {
			key: (w) => `polar:${w.op}${'user' in w ? `:${w.user}` : 'order' in w ? `:${w.order}` : ''}`,
			// Loaded at call time: billing's webhook sends the billing actor messages (actors ->
			// outbox), so a static import of billing-events would close an import cycle (I-183).
			deliver: async (ctx, w) => (await import('../ops/billing-events')).polarWrite(ctx, w)
		}
	}
});
