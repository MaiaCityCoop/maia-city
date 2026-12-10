// I-220: GitHub's webhook (the avenMAIA App's). I-308: verified through the one inbound door
// (api/inbound.ts): its X-Hub-Signature-256 over the raw body, with the secret set on live only, is
// checked before anything is read, and each signed body applies once (GitHub signs no delivery id).
// Without a secret every call is refused; the reconcile pass's refresh still brings PR state back.
// I-335: the op webhook.github applies it, run as GitHub's declared principal.
import { Hono } from 'hono';
import { webhook } from './webhook';

export const githubWebhook = new Hono();

githubWebhook.post(
	'/',
	webhook({ provider: 'github', op: 'webhook.github', event: 'x-github-event' })
);
