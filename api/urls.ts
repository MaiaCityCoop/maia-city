// The fixed public addresses, free of runtime env so CI scripts can import them too (I-132).
// api/config.ts re-exports them.

/** The live API: https://<live branch id>-api<function host suffix>. */
export const LIVE_API_URL =
	'https://br-silent-hall-bh3dqkli-api.compute.c-10.eu-central-1.aws.neon.tech';

/** Where Zernio sends its webhooks: the live API function, not the static site at maia.city. */
export const ZERNIO_WEBHOOK_URL = `${LIVE_API_URL}/webhooks/zernio`;
