// I-148: Postmark's webhooks. Outbound events (delivery, bounce, spam, open, click, subscription
// change) arrive at /webhooks/postmark, inbound mail at /webhooks/postmark/inbound. Both carry
// HTTP basic auth whose password I-147's sync derives from this environment's server token
// (api/mail/webhook.ts); without a token, or with the wrong password, every call is refused.
import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { config } from '../config';
import type { User } from '../identity';
import { postmarkWebhookAuth } from '../mail/webhook';
import { contextFor } from '../ops';
import { applyMailEvent, storeInbound } from '../ops/mail';
import { credential } from '../services';

/** Postmark, as the writer of what it reports: no person, no agent, no role to act with. */
const POSTMARK: User = {
	id: 'postmark',
	name: 'Postmark',
	role: 'traveler',
	liveRole: 'traveler',
	agent: false
};

/** True only for Postmark's own basic auth, compared in constant time. */
export function isPostmark(header: string | undefined) {
	const token = credential('postmark');
	if (!token || !header?.startsWith('Basic ')) return false;
	const { Username, Password } = postmarkWebhookAuth(token);
	const want = Buffer.from(`${Username}:${Password}`);
	const got = Buffer.from(Buffer.from(header.slice(6), 'base64').toString('utf8'));
	return got.length === want.length && timingSafeEqual(got, want);
}

export const postmarkWebhook = new Hono();

postmarkWebhook.use('*', async (c, next) => {
	if (!isPostmark(c.req.header('authorization'))) return c.json({ error: 'unauthorized' }, 401);
	await next();
});

postmarkWebhook.post('/', async (c) =>
	c.json(await applyMailEvent(contextFor(POSTMARK), await c.req.json()))
);

postmarkWebhook.post('/inbound', async (c) =>
	c.json(await storeInbound(contextFor(POSTMARK), await c.req.json()))
);
