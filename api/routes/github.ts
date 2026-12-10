// I-220: GitHub's webhook (the avenMAIA App's). I-308: verified through the one inbound door
// (api/inbound.ts): its X-Hub-Signature-256 over the raw body, with the secret set on live only, is
// checked before anything is read, and each signed body applies once (GitHub signs no delivery id).
// Without a secret every call is refused; the reconcile pass's refresh still brings PR state back.
import { Hono } from 'hono';
import { systemPrincipal } from '../principal';
import { once, verifyInbound } from '../inbound';
import { contextFor } from '../ops';
import { applyDelivery } from '../ops/github-events';

export const githubWebhook = new Hono();

githubWebhook.post('/', async (c) => {
	const ctx = contextFor(systemPrincipal('github', 'GitHub'));
	const inbound = await verifyInbound(ctx, 'github', c.req.raw);
	if (!inbound) return c.json({ error: 'bad_signature' }, 401);
	const event = c.req.header('x-github-event');
	if (!event) return c.json({ error: 'not_a_delivery' }, 400);
	if (event === 'ping') return c.json({ pong: true });
	return c.json(
		await once(
			ctx,
			inbound,
			() => applyDelivery(ctx, inbound.id, event, JSON.parse(inbound.body)),
			{ duplicate: true }
		)
	);
});
