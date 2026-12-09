// I-128: Zernio's webhook. Its X-Zernio-Signature (HMAC-SHA256 of the raw body, with the secret
// set on live only) is checked before anything is read; without a secret every call is refused,
// and the reconcile poll still brings the state back. Only post events change anything.
import { Hono } from 'hono';
import * as z from 'zod';
import { config } from '../config';
import type { User } from '../identity';
import { contextFor } from '../ops';
import { applyEvent } from '../ops/content-publish';
import { verifySignature, zernioPost } from '../zernio';
import { credential } from '../services';

/** Zernio, as the writer of what it reports: no person, no agent, no role to act with. */
const ZERNIO: User = {
	id: 'zernio',
	name: 'Zernio',
	role: 'traveler',
	liveRole: 'traveler',
	agent: false
};

/** I-244: a webhook's body, checked after its signature and before it is read. */
const zernioEvent = z.object({
	id: z.string().optional(),
	event: z.string().optional(),
	post: zernioPost.optional()
});

export const zernioWebhook = new Hono();

zernioWebhook.post('/', async (c) => {
	const raw = await c.req.text();
	if (
		!verifySignature(credential('zernioWebhook'), raw, c.req.header('x-zernio-signature') ?? null)
	)
		return c.json({ error: 'bad_signature' }, 401);
	const parsed = zernioEvent.safeParse(JSON.parse(raw));
	if (!parsed.success) return c.json({ error: 'bad_payload' }, 400);
	const event = parsed.data;
	if (!event.id || !event.event?.startsWith('post.') || !event.post)
		return c.json({ applied: false });
	return c.json(
		await applyEvent(contextFor(ZERNIO), { id: event.id, event: event.event, post: event.post })
	);
});
