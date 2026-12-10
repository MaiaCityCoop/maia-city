// I-128: Zernio's webhook. I-308: verified through the one inbound door (api/inbound.ts): its
// X-Zernio-Signature (HMAC-SHA256 of the raw body, with the secret set on live only) is checked
// before anything is read, and each event id inside the signed body applies once. Without a secret
// every call is refused, and the reconcile poll still brings the state back. Only post events
// change anything.
import { Hono } from 'hono';
import * as z from 'zod';
import { systemPrincipal } from '../principal';
import { once, verifyInbound } from '../inbound';
import { contextFor } from '../ops';
import { applyEvent } from '../ops/content-publish';
import { zernioPost } from '../zernio';

/** I-244: a webhook's body, checked after its signature and before it is read. */
const zernioEvent = z.object({
	id: z.string().optional(),
	event: z.string().optional(),
	post: zernioPost.optional()
});

export const zernioWebhook = new Hono();

zernioWebhook.post('/', async (c) => {
	const ctx = contextFor(systemPrincipal('zernio', 'Zernio'));
	const inbound = await verifyInbound(ctx, 'zernio', c.req.raw);
	if (!inbound) return c.json({ error: 'bad_signature' }, 401);
	const parsed = zernioEvent.safeParse(JSON.parse(inbound.body));
	if (!parsed.success) return c.json({ error: 'bad_payload' }, 400);
	const event = parsed.data;
	if (!event.event?.startsWith('post.') || !event.post) return c.json({ applied: false });
	const { post } = event;
	return c.json(
		await once(ctx, inbound, () => applyEvent(ctx, { id: inbound.id, event: event.event!, post }), {
			applied: false,
			duplicate: true
		})
	);
});
