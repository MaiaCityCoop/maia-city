// Picks the transport from what the API returns; callers never know which one runs.
import { neonSubscription } from './neon';
import { streamSubscription } from './stream';
import type { LiveHandle, LiveSubscription } from './types';

export async function subscribeLive<Row>(
	fetchHandle: () => Promise<LiveHandle>
): Promise<LiveSubscription<Row>> {
	const handle = await fetchHandle();
	return handle.kind === 'neon'
		? neonSubscription<Row>(handle, fetchHandle)
		: streamSubscription<Row>(handle, fetchHandle);
}

export type { LiveHandle, LiveStatus, LiveSubscription } from './types';
