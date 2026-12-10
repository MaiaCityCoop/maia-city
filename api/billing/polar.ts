// I-133: the one way to Polar. The official client on the server POLAR_SERVER names, only where a
// key is set (next: sandbox, live: production); everywhere else there is none, and billing answers
// billing_unavailable. Tests install a fake with the methods they need. I-398: the client sends
// every request through egress('polar'), so Polar is held to its declared hosts, timeout and stats
// like every other service.
import { createPolar, createPolarCore, type Polar } from '@polar-sh/sdk/2026-10';
import { config } from '../config';
import { credential, egress } from '../services';

let installed: Polar | null = null;

type Send = (
	request: [string, RequestInit],
	options?: { signal?: AbortSignal }
) => Promise<Response>;

/**
 * The SDK's client sends with the global fetch and takes no other (sendRequest, read in
 * @polar-sh/sdk 2026-10): every service method goes through its prototype's sendRequest, so that one
 * method is carried by egress instead. Its own timeout is left to egress's.
 */
function throughEgress() {
	const proto = Object.getPrototypeOf(createPolarCore({ accessToken: '' })) as {
		sendRequest: Send;
	};
	proto.sendRequest = ([url, init], options) =>
		egress('polar', url, {
			...init,
			signal:
				options?.signal && init.signal
					? AbortSignal.any([options.signal, init.signal])
					: (options?.signal ?? init.signal ?? undefined)
		});
}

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
	throughEgress();
	installed = createPolar({ accessToken, environment });
	return installed;
}
