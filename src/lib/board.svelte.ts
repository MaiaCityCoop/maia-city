import { PUBLIC_REALTIME_URL } from '$app/env/public';
import {
	createRealtimeClient,
	QueryRefreshController,
	type LiveQueryState,
	type MaterializedLiveQuerySubscription,
	type SealedLiveQuery
} from '@neon/realtime/client';
import { apiJson } from './api';

export type Status = 'todo' | 'doing' | 'done';
export type Todo = {
	id: string;
	title: string;
	status: Status;
	position: number;
	attachment_name: string | null;
	created_at: Date;
};
type Write = { id: string; txid: string };

const fetchSealed = () => apiJson<SealedLiveQuery<Todo>>('/api/todos/live', { method: 'POST' });

/** The Kanban board as a live query: Postgres → Neon Realtime → this rune state. */
export class Board {
	todos = $state<Todo[]>([]);
	status = $state<LiveQueryState['status']>('connecting');
	error = $state<string | null>(null);

	#client = createRealtimeClient({ url: PUBLIC_REALTIME_URL });
	#sub?: MaterializedLiveQuerySubscription<Todo>;
	#refresh?: QueryRefreshController<Todo>;

	async start() {
		const sealed = await fetchSealed();
		const sub = this.#client.subscribe(sealed);
		this.#sub = sub;
		sub.onChange((snap) => {
			this.todos = [...(snap.data ?? [])];
			this.status = snap.status;
			this.error = snap.error?.message ?? null;
		});
		// Sealed queries are short-lived: renew before they expire.
		this.#refresh = new QueryRefreshController<Todo>({
			query: sealed,
			refreshQuery: fetchSealed,
			renewSubscription: (q) => sub.renew(q),
			onRefreshExhausted: (e) => (this.error = String(e)),
			subscription: sub
		});
		this.#refresh.start();
	}

	stop() {
		this.#refresh?.stop();
		this.#sub?.unsubscribe();
		this.#client.close();
	}

	/** Wait until our own write is visible in the live result. */
	async #synced(write: Write) {
		await this.#sub?.awaitTxId(write.txid, 10_000).catch(() => {});
	}

	async add(title: string) {
		await this.#synced(
			await apiJson<Write>('/api/todos', {
				method: 'POST',
				body: JSON.stringify({ id: crypto.randomUUID(), title })
			})
		);
	}

	async update(id: string, changes: Partial<Pick<Todo, 'title' | 'status' | 'position'>>) {
		await this.#synced(
			await apiJson<Write>(`/api/todos/${id}`, { method: 'PATCH', body: JSON.stringify(changes) })
		);
	}

	async remove(id: string) {
		await this.#synced(await apiJson<Write>(`/api/todos/${id}`, { method: 'DELETE' }));
	}

	async attach(id: string, file: File) {
		const body = new FormData();
		body.set('file', file);
		await this.#synced(
			await apiJson<Write>(`/api/todos/${id}/attachment`, { method: 'PUT', body })
		);
	}

	async attachmentUrl(id: string) {
		return (await apiJson<{ url: string }>(`/api/todos/${id}/attachment`)).url;
	}
}
