// Pages paint from the last rows they saw, then live data replaces them (I-18). This is
// Realtime's initialData pattern: rows are seeded while the subscription connects. Only
// row arrays are ever stored, never sealed queries, tokens or row ids.
import type { LiveStatus, LiveSubscription } from './types';

/** Where rows are kept: IndexedDB in the browser, a Map in tests. */
export interface SeedStorage {
	get(key: string): Promise<string | null>;
	set(key: string, value: string): Promise<void>;
	clear?(): Promise<void>;
}

/** Rows are kept per user, per query and per schema version. */
export const seedKey = (user: string, query: string, schema: string) =>
	`seed:${schema}:${user}:${query}`;

const looksLikeHandle = (v: unknown) =>
	!!v && typeof v === 'object' && !Array.isArray(v) && ('sealed' in v || 'kind' in v || 'url' in v);

export function createSeedStore(storage: SeedStorage) {
	return {
		async load<Row>(key: string): Promise<Row[] | null> {
			try {
				const raw = await storage.get(key);
				const rows = raw ? JSON.parse(raw) : null;
				return Array.isArray(rows) ? (rows as Row[]) : null;
			} catch {
				return null;
			}
		},
		async save<Row>(key: string, rows: Row[]): Promise<void> {
			if (!Array.isArray(rows) || looksLikeHandle(rows))
				throw new Error('seed store keeps row arrays only');
			await storage.set(key, JSON.stringify(rows));
		},
		clear: () => storage.clear?.() ?? Promise.resolve()
	};
}
export type SeedStore = ReturnType<typeof createSeedStore>;

/**
 * I-234: a one-shot op seeded like a live query. The stored row paints while the fetch runs, and
 * the fetch never waits on the store: IndexedDB can stall (Safari), and a page that awaited it
 * first hung on Loading with no error. The fresh row wins and is stored for the next load.
 */
export async function seededFetch<Row>(
	store: SeedStore,
	key: string,
	fetch: () => Promise<Row>,
	paint: (stored: Row) => void
): Promise<Row> {
	let fresh = false;
	store.load<Row>(key).then((rows) => {
		if (rows?.[0] && !fresh) paint(rows[0]);
	});
	const row = await fetch();
	fresh = true;
	// the seed cache is only a speed-up; the row is already shown
	store.save(key, [row]).catch(() => {});
	return row;
}

type Snapshot<Row> = { rows: Row[]; status: LiveStatus; error: string | null };

/**
 * A live subscription that shows the stored rows at once (status connecting), then the
 * live rows, and stores every live snapshot for the next load.
 */
export function seeded<Row>(
	start: () => Promise<LiveSubscription<Row>>,
	store: SeedStore,
	key: string
): LiveSubscription<Row> {
	const listeners = new Set<(s: Snapshot<Row>) => void>();
	let current: Snapshot<Row> | null = null;
	let live = false;
	let closed = false;
	const emit = (s: Snapshot<Row>) => {
		current = s;
		for (const l of listeners) l(s);
	};

	store.load<Row>(key).then((rows) => {
		if (rows && !live && !closed) emit({ rows, status: 'connecting', error: null });
	});
	const sub = start().then((s) => {
		if (closed) s.close();
		s.onChange((snap) => {
			if (snap.status === 'live') {
				live = true;
				// the seed cache is only a speed-up; the live rows are already shown
				store.save(key, snap.rows).catch(() => {});
			}
			// Keep the seeded rows on screen until the first live result arrives.
			if (!live && current && snap.rows.length === 0)
				emit({ ...current, status: snap.status, error: snap.error });
			else emit(snap);
		});
		return s;
	});

	return {
		onChange(listener) {
			listeners.add(listener);
			if (current) listener(current);
			return () => listeners.delete(listener);
		},
		awaitTxId: async (txid, timeout) => (await sub).awaitTxId(txid, timeout),
		close() {
			closed = true;
			listeners.clear();
			// closing a subscription that never opened has nothing to close
			sub.then((s) => s.close()).catch(() => {});
		}
	};
}
