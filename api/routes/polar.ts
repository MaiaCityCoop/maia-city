// I-134: Polar's webhook. The Standard Webhooks signature is checked on the raw body with the
// secret billing.sync stored when it registered this endpoint (next only); without it every call
// is refused, and the reconcile job still brings citizenship back.
import { Hono } from 'hono';
import type { User } from '../identity';
import { contextFor } from '../ops';
import { handleWebhook } from '../ops/billing-events';

/** Polar, as the writer of what it reports: no person, no agent, no role to act with. */
const POLAR: User = {
	id: 'polar',
	name: 'Polar',
	role: 'traveler',
	liveRole: 'traveler',
	agent: false
};

export const polarWebhook = new Hono();

polarWebhook.post('/', async (c) => {
	const r = await handleWebhook(
		contextFor(POLAR),
		{
			id: c.req.header('webhook-id') ?? null,
			timestamp: c.req.header('webhook-timestamp') ?? null,
			signature: c.req.header('webhook-signature') ?? null
		},
		await c.req.text()
	);
	return c.json(r.body, r.status);
});
