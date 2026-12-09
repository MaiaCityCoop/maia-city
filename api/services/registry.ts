// I-188: every secret this API holds, ours and third parties', declared once. Each has the one file
// allowed to ask for it (its owner) and the hosts it may be sent to. Nothing outside api/services
// names a secret or reads one; an owner asks credential(name) and gets the value at call time, so a
// key set later (a test, a rotated secret) is seen on the next call. G-219 holds this.

export type Secret = {
	/** The environment variable that carries it. */
	env: string;
	/** The files allowed to call credential() for it: the service's seam, nothing else. */
	owners: string[];
	/** Where it may be sent; empty for one that never leaves this process (a signing key). */
	hosts: string[];
	description: string;
};

export const SECRETS = {
	database: {
		env: 'DATABASE_URL',
		owners: ['api/adapters/index.ts'],
		hosts: ['neon.tech'],
		description: "This environment's Postgres: the pool the Neon adapters open."
	},
	realtime: {
		env: 'NEON_REALTIME_SECRET',
		owners: ['api/adapters/index.ts'],
		hosts: [],
		description: 'Seals the live queries a browser may subscribe to (Neon Realtime).'
	},
	auth: {
		env: 'BETTER_AUTH_SECRET',
		owners: ['api/auth.ts'],
		hosts: [],
		description:
			"Better Auth's signing secret: the account system (live) refuses to start without it."
	},
	redpill: {
		env: 'REDPILL_API_KEY',
		owners: ['api/ai.ts', 'api/asr.ts', 'api/ops/brain-recall.ts'],
		hosts: ['tee.redpill.ai'],
		description: "avenMAIA's model, speech to text and the brain's embeddings, set on live only."
	},
	embed: {
		env: 'BRAIN_EMBED_KEY',
		owners: ['api/ops/brain-recall.ts'],
		hosts: ['tee.redpill.ai'],
		description: "The only key PGlite (dev, tests) embeds with; it never borrows RedPill's."
	},
	polar: {
		env: 'POLAR_API_KEY',
		owners: ['api/billing/polar.ts'],
		hosts: ['api.polar.sh', 'sandbox-api.polar.sh'],
		description: "Polar's organization key: next the sandbox org's, live the production org's."
	},
	postmark: {
		env: 'POSTMARK_SERVER_TOKEN',
		owners: ['api/mail/index.ts', 'api/routes/postmark.ts'],
		hosts: ['api.postmarkapp.com'],
		description: "Postmark's server token; its webhooks authenticate with a pair derived from it."
	},
	githubAppId: {
		env: 'MAIA_BOT_APP_ID',
		owners: ['api/forge.ts'],
		hosts: ['api.github.com'],
		description: "The GitHub App's id; useless without its key, kept beside it."
	},
	githubKey: {
		env: 'MAIA_BOT_PRIVATE_KEY',
		owners: ['api/forge.ts'],
		hosts: ['api.github.com'],
		description: "The GitHub App's private key: the judge posts its check with it (live only)."
	},
	zernio: {
		env: 'ZERNIO_API_KEY',
		owners: ['api/zernio.ts'],
		hosts: ['api.zernio.com'],
		description: 'Publishing through Zernio (live only); without it a fake publishes nowhere.'
	},
	zernioWebhook: {
		env: 'ZERNIO_WEBHOOK_SECRET',
		owners: ['api/routes/zernio.ts'],
		hosts: [],
		description: "Checks Zernio's webhook signature; never sent anywhere."
	},
	supadata: {
		env: 'SUPADATA_API_KEY',
		owners: ['api/extract/supadata.ts'],
		hosts: ['api.supadata.ai'],
		description: "Transcripts of other channels' YouTube videos (live only)."
	}
} as const satisfies Record<string, Secret>;

export type SecretName = keyof typeof SECRETS;
