// I-134: Polar's webhook. I-308: verified through the one inbound door (api/inbound.ts): the
// Standard Webhooks signature over the raw body, with the secret billing.sync stored when it
// registered this endpoint (next only), within the one window; each webhook-id applies once.
// Without the secret every call is refused, and the reconcile still brings citizenship back.
import { Hono } from 'hono';
import { systemPrincipal } from '../principal';
import { once, verifyInbound } from '../inbound';
import { contextFor } from '../ops';
import { handleWebhook } from '../ops/billing-events';

export const polarWebhook = new Hono();

polarWebhook.post('/', async (c) => {
	const ctx = contextFor(systemPrincipal('polar', 'Polar'));
	const inbound = await verifyInbound(ctx, 'polar', c.req.raw);
	if (!inbound) return c.json({ error: 'bad_signature' }, 401);
	const r = await once(ctx, inbound, () => handleWebhook(ctx, inbound), {
		status: 200 as const,
		body: { applied: false, duplicate: true }
	});
	return c.json(r.body, r.status);
});
