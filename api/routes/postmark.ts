// I-148: Postmark's webhooks. Outbound events (delivery, bounce, spam, open, click, subscription
// change) arrive at /webhooks/postmark, inbound mail at /webhooks/postmark/inbound. I-308: both go
// through the one inbound door (api/inbound.ts): the HTTP basic auth whose password I-147's sync
// derives from this environment's server token, then each body applies once (Postmark signs no key
// of its own). Without a token, or with the wrong password, every call is refused.
import { Hono } from 'hono';
import { systemPrincipal } from '../principal';
import { once, verifyInbound } from '../inbound';
import { contextFor } from '../ops';
import { applyMailEvent, postmarkEvent, postmarkInbound, storeInbound } from '../ops/mail';

export const postmarkWebhook = new Hono();

const parse = (body: string): unknown => {
	try {
		return JSON.parse(body);
	} catch {
		return null; // not JSON: refused by the shape below
	}
};

// I-244: a body that is not JSON, or not Postmark's shape, is refused before anything is stored.
postmarkWebhook.post('/', async (c) => {
	const ctx = contextFor(systemPrincipal('postmark', 'Postmark'));
	const inbound = await verifyInbound(ctx, 'postmark', c.req.raw);
	if (!inbound) return c.json({ error: 'unauthorized' }, 401);
	const e = postmarkEvent.safeParse(parse(inbound.body));
	if (!e.success) return c.json({ error: 'bad_payload' }, 400);
	return c.json(await once(ctx, inbound, () => applyMailEvent(ctx, e.data), { applied: false }));
});

postmarkWebhook.post('/inbound', async (c) => {
	const ctx = contextFor(systemPrincipal('postmark', 'Postmark'));
	const inbound = await verifyInbound(ctx, 'postmark', c.req.raw);
	if (!inbound) return c.json({ error: 'unauthorized' }, 401);
	const m = postmarkInbound.safeParse(parse(inbound.body));
	if (!m.success) return c.json({ error: 'bad_payload' }, 400);
	return c.json(await once(ctx, inbound, () => storeInbound(ctx, m.data), { stored: false }));
});
