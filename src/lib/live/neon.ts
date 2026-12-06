// live and next: Neon Realtime over WebSocket, renewing sealed queries before they expire.
import { PUBLIC_REALTIME_URL } from '$app/env/public';
import {
	createRealtimeClient,
	QueryRefreshController,
	type SealedLiveQuery
} from '@neon/realtime/client';
import type { LiveHandle, LiveSubscription } from './types';

export function neonSubscription<Row>(
	first: Extract<LiveHandle, { kind: 'neon' }>,
	refetch: () => Promise<LiveHandle>
): LiveSubscription<Row> {
	const client = createRealtimeClient({ url: PUBLIC_REALTIME_URL });
	const sealed = first.sealed as SealedLiveQuery<Row>;
	const sub = client.subscribe(sealed);
	const refresh = new QueryRefreshController<Row>({
		query: sealed,
		refreshQuery: async () => {
			const h = await refetch();
			if (h.kind !== 'neon') throw new Error('live transport changed');
			return h.sealed as SealedLiveQuery<Row>;
		},
		renewSubscription: (q) => sub.renew(q),
		onRefreshExhausted: () => {},
		subscription: sub
	});
	refresh.start();
	return {
		onChange: (listener) =>
			sub.onChange((s) =>
				listener({ rows: [...(s.data ?? [])], status: s.status, error: s.error?.message ?? null })
			),
		awaitTxId: (txid, timeout) => sub.awaitTxId(txid, timeout),
		close: () => {
			refresh.stop();
			sub.unsubscribe();
			client.close();
		}
	};
}
