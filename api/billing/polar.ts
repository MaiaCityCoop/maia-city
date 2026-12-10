// I-133: the one way to Polar. The official client on the server POLAR_SERVER names, only where a
// key is set (next: sandbox, live: production); everywhere else there is none, and billing answers
// billing_unavailable. Tests install a fake with the methods they need.
import { createPolar, type Polar } from '@polar-sh/sdk/2026-10';
import { config } from '../config';
import { credential } from '../services';

let installed: Polar | null = null;

/** Tests only. */
export function setPolar(polar: Polar | null) {
	installed = polar;
}

export function getPolar(): Polar | null {
	const accessToken = credential('polar');
	const { environment } = config.polar;
	if (installed || !accessToken) return installed;
	// I-401: never a guessed server; a deployed process refuses to start without one (boot.ts).
	if (!environment) throw new Error('POLAR_SERVER is not set: no Polar client on a guessed server');
	installed = createPolar({ accessToken, environment, timeout: 30 });
	return installed;
}
