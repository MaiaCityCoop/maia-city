// I-322: the judge's seal key and check. Its own module so the judge (which writes the seal) and the
// reuse path (which checks it) share it without importing each other.
import { isPglite } from './config';
import { sealHolds, sealKey, type Sealed } from './gates';
import { credential } from './services';

/** I-322: a local database's key: this process's own, so its seals hold only while it runs. */
const localKey = crypto.getRandomValues(new Uint8Array(32));

/**
 * I-322: the key the judge seals verdicts with, derived from the auth secret under its own label.
 * Locally (PGlite) without one, the process's own random key. Elsewhere without a secret there is
 * no key: nothing is sealed, so nothing is reused and every gate is measured.
 */
export function judgeKey() {
	const secret = credential('auth');
	if (secret) return sealKey(secret);
	return isPglite ? localKey : null;
}

/** I-322: whether a verdict row is one the judge wrote and nothing changed since. */
export function judgeSealed(row: Sealed & { seal: string | null }) {
	const key = judgeKey();
	return !!key && sealHolds(key, row);
}
