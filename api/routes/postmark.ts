// I-148: Postmark's webhooks. Outbound events (delivery, bounce, spam, open, click, subscription
// change) arrive at /webhooks/postmark, inbound mail at /webhooks/postmark/inbound. I-308: both go
// through the one inbound door (api/inbound.ts): the HTTP basic auth whose password I-147's sync
// derives from this environment's server token, then each body applies once (Postmark signs no key
// of its own). Without a token, or with the wrong password, every call is refused. I-335: the ops
// webhook.postmark and webhook.postmark_inbound apply them, run as Postmark's declared principal;
// a body that is not Postmark's shape is refused (400) before anything is stored (I-244).
import { Hono } from 'hono';
import { webhook } from './webhook';

export const postmarkWebhook = new Hono();

postmarkWebhook.post(
	'/',
	webhook({ provider: 'postmark', op: 'webhook.postmark', refused: 'unauthorized' })
);

postmarkWebhook.post(
	'/inbound',
	webhook({ provider: 'postmark', op: 'webhook.postmark_inbound', refused: 'unauthorized' })
);
