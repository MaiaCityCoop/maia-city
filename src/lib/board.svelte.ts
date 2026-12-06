import { apiJson } from './api';
import { subscribeLive, type LiveHandle, type LiveStatus, type LiveSubscription } from './live';

export type Status = 'todo' | 'doing' | 'done';
export type Todo = {
	id: string;
	title: string;
	status: Status;
	position: number;
	attachment_name: string | null;
	created_at: Date | string;
};
type Write = { id: string; txid: string };

/** The Kanban board as a live query; transport-agnostic (see src/lib/live). */
export class Board {
	todos = $state<Todo[]>([]);
	status = $state<LiveStatus>('connecting');
	error = $state<string | null>(null);

	#sub?: LiveSubscription<Todo>;

	async start() {
		this.#sub = await subscribeLive<Todo>(() =>
			apiJson<LiveHandle>('/api/todos/live', { method: 'POST' })
		);
		this.#sub.onChange(({ rows, status, error }) => {
			this.todos = rows;
			this.status = status;
			this.error = error;
		});
	}

	stop() {
		this.#sub?.close();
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
