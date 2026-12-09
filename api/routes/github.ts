// I-220: GitHub's webhook (the avenMAIA App's). Its X-Hub-Signature-256 (HMAC-SHA256 of the raw
// body, with the secret set on live only) is checked before anything is read; without a secret
// every call is refused, and the reconcile pass's refresh still brings PR state back. Each
// delivery applies once (X-GitHub-Delivery).
import { Hono } from 'hono';
import type { User } from '../identity';
import { contextFor } from '../ops';
import { applyDelivery, verifyGithub } from '../ops/github-events';
import { credential } from '../services';

/** GitHub, as the writer of what it reports: no person, no agent, no role to act with. */
const GITHUB: User = {
	id: 'github',
	name: 'GitHub',
	role: 'traveler',
	liveRole: 'traveler',
	agent: false
};

export const githubWebhook = new Hono();

githubWebhook.post('/', async (c) => {
	const raw = await c.req.text();
	if (!verifyGithub(credential('githubWebhook'), raw, c.req.header('x-hub-signature-256') ?? null))
		return c.json({ error: 'bad_signature' }, 401);
	const id = c.req.header('x-github-delivery');
	const event = c.req.header('x-github-event');
	if (!id || !event) return c.json({ error: 'not_a_delivery' }, 400);
	if (event === 'ping') return c.json({ pong: true });
	return c.json(await applyDelivery(contextFor(GITHUB), id, event, JSON.parse(raw)));
});
