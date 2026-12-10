// I-128: Zernio's webhook. I-308: verified through the one inbound door (api/inbound.ts): its
// X-Zernio-Signature (HMAC-SHA256 of the raw body, with the secret set on live only) is checked
// before anything is read, and each event id inside the signed body applies once. Without a secret
// every call is refused, and the reconcile poll still brings the state back. I-335: the op
// webhook.zernio applies it, run as Zernio's declared principal; only post events change anything.
import { Hono } from 'hono';
import { webhook } from './webhook';

export const zernioWebhook = new Hono();

zernioWebhook.post('/', webhook({ provider: 'zernio', op: 'webhook.zernio' }));
