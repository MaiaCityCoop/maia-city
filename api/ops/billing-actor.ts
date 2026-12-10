// I-267: billing (Polar) as an actor. Its hourly tick reconciles, and syncs products and our webhook
// once for each deployed commit (what billing-sync.yml did after a deploy). Webhook events that need
// Polar again come as messages. Every Polar call is an effect through the outbox's polar adapter.
import * as z from 'zod';
import { defineActor, registerActor, tickPayload } from '../actors';

export const billingActor = defineActor({
	kind: 'billing',
	description:
		"Keeps citizenship and the mirror in sync with Polar: an hourly tick reconciles and syncs products and the webhook once per deployed commit; a subscription event asks Polar for the customer's state, an order event keeps its invoice.",
	initial: 'running',
	data: { synced: null as string | null },
	states: ['running'],
	transitions: [],
	messages: {
		tick: tickPayload,
		customer: z.object({ user: z.string().min(1).max(200) }),
		order: z.object({ order: z.string().min(1).max(200) })
	},
	effects: ['polar'],
	tick: { every_s: 3600, deploy: true },
	handle: (s, m) => {
		if (m.type === 'customer')
			return {
				effects: [
					{ adapter: 'polar', write: { kind: 'polar', op: 'customer', user: m.payload.user } }
				]
			};
		if (m.type === 'order')
			return {
				effects: [
					{ adapter: 'polar', write: { kind: 'polar', op: 'invoices', order: m.payload.order } }
				]
			};
		const commit = m.payload.commit;
		const deploy = commit !== null && commit !== s.data.synced;
		return {
			data: deploy ? { synced: commit } : s.data,
			effects: [
				...(deploy
					? [
							{
								adapter: 'polar' as const,
								write: { kind: 'polar' as const, op: 'sync' as const, commit }
							}
						]
					: []),
				{ adapter: 'polar', write: { kind: 'polar', op: 'reconcile' } }
			]
		};
	}
});

registerActor(billingActor);
