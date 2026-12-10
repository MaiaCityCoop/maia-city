// The one place that picks implementations. Nothing else checks the environment.
import { config } from '../config';
import { neonAdapters } from './neon';
import type { Adapters } from './types';
import { requiredCredential } from '../services';

let current: Adapters | undefined;

/** api/dev.ts installs the PGlite adapters before the app loads. */
export function setAdapters(adapters: Adapters) {
	current = adapters;
}

export function getAdapters(): Adapters {
	if (!current) {
		// Deployed on Neon (live, next).
		current = neonAdapters(
			requiredCredential('database'),
			config.bucket,
			requiredCredential('realtime')
		);
	}
	return current;
}

/** I-374: local runs (api/local.ts) install these; the deployed API never calls them. */
export { pgliteAdapters } from './pglite';
export type { Adapters, Database, FileStore, LiveHandle, LiveQueries, LiveQuery } from './types';
