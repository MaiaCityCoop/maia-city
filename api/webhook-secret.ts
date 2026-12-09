// I-220: the secret GitHub signs its webhook deliveries with, derived from the avenMAIA App's
// private key (which live and CI already hold), so there is no second secret to create, store or
// rotate apart from the key. The live API checks deliveries with it; the github-webhook workflow
// registers the webhook with it. The derivation is one-way: the secret reveals nothing of the key.
// No package imports: the workflow runs it without `bun install`.
import { createHmac } from 'node:crypto';

/** The webhook secret for an App key, however its newlines were stored. */
export const webhookSecret = (pem: string) =>
	createHmac('sha256', pem.replace(/\\n/g, '\n').trim())
		.update('maia.city github webhook v1')
		.digest('hex');
