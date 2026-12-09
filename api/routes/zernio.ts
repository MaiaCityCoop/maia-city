// I-128: Zernio's webhook. Its X-Zernio-Signature (HMAC-SHA256 of the raw body, with the secret
// set on live only) is checked before anything is read; without a secret every call is refused,
// and the reconcile poll still brings the state back. Only post events change anything.
import { Hono } from 'hono';
import { config } from '../config';
import type { User } from '../identity';
import { contextFor } from '../ops';
import { applyEvent } from '../ops/content-publish';
import { verifySignature, type ZernioPost } from '../zernio';
import { credential } from '../services';

/** Zernio, as the writer of what it reports: no person, no agent, no role to act with. */
const ZERNIO: User = {
	id: 'zernio',
	name: 'Zernio',
	role: 'traveler',
	liveRole: 'traveler',
	agent: false
};

export const zernioWebhook = new Hono();

zernioWebhook.post('/', async (c) => {
	const raw = await c.req.text();
	if (
		!verifySignature(credential('zernioWebhook'), raw, c.req.header('x-zernio-signature') ?? null)
	)
		return c.json({ error: 'bad_signature' }, 401);
	const event = JSON.parse(raw) as { id?: string; event?: string; post?: ZernioPost };
	if (!event.id || !event.event?.startsWith('post.') || !event.post)
		return c.json({ applied: false });
	return c.json(
		await applyEvent(contextFor(ZERNIO), { id: event.id, event: event.event, post: event.post })
	);
});
