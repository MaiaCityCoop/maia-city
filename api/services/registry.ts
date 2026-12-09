// I-188: every secret this API holds, ours and third parties', declared once. Each has the one file
// allowed to ask for it (its owner) and the hosts it may be sent to. Nothing outside api/services
// names a secret or reads one; an owner asks credential(name) and gets the value at call time, so a
// key set later (a test, a rotated secret) is seen on the next call. G-221 holds this.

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

/**
 * I-189: every third party this API calls, declared once. The transport (api/services/transport.ts)
 * refuses any other host, times every call out, retries only what is safe to repeat (GET, HEAD, or
 * a request with an Idempotency-Key) and records each call's duration and outcome. Hosts under the
 * reserved .invalid domain are let through for tests: they can never resolve.
 */
export type Service = {
	/** Hosts it may reach (a host or any subdomain of it); 'public' for any public address. */
	hosts: readonly string[] | 'public';
	/** Each attempt is aborted after this long. */
	timeoutMs: number;
	/** Tries in all for a request that is safe to repeat; 1 = never retried. */
	attempts: number;
	description: string;
};

export const SERVICES = {
	github: {
		hosts: ['api.github.com'],
		timeoutMs: 15_000,
		attempts: 3,
		description: 'The forge: PR facts, checks and dispatches, with the GitHub App token.'
	},
	zernio: {
		hosts: ['api.zernio.com'],
		timeoutMs: 30_000,
		attempts: 3,
		description: 'Publishing: every write carries an Idempotency-Key, so a retry never posts twice.'
	},
	supadata: {
		hosts: ['api.supadata.ai'],
		timeoutMs: 30_000,
		attempts: 2,
		description: "Transcripts of other channels' YouTube videos."
	},
	redpill: {
		hosts: ['redpill.ai'],
		timeoutMs: 60_000,
		attempts: 1,
		description:
			'Plain embeddings for scripts; the API itself reaches RedPill only through the attested connection (api/ai.ts).'
	},
	polarFiles: {
		// The link comes from Polar's authenticated answer; its host is not documented (I-189 keeps
		// pinning it open until a production download shows it).
		hosts: 'public',
		timeoutMs: 30_000,
		attempts: 3,
		description: 'Invoice PDFs Polar hands us a link to.'
	},
	web: {
		hosts: 'public',
		timeoutMs: 15_000,
		attempts: 1,
		description: 'Any public link a resource is read from (api/extract/net.ts guards each address).'
	}
} as const satisfies Record<string, Service>;

export type ServiceName = keyof typeof SERVICES;
