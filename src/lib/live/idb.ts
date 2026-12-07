// The browser's seed storage: one IndexedDB object store of JSON strings. Falls back to
// nothing (no seeding) where IndexedDB is unavailable, e.g. private windows.
import type { SeedStorage } from './seed';

const DB = 'maia-seed';
const STORE = 'rows';

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	return open().then(
		(db) =>
			new Promise<T>((resolve, reject) => {
				const req = fn(db.transaction(STORE, mode).objectStore(STORE));
				req.onsuccess = () => resolve(req.result);
				req.onerror = () => reject(req.error);
			})
	);
}

export const idbStorage: SeedStorage = {
	get: (key) =>
		typeof indexedDB === 'undefined'
			? Promise.resolve(null)
			: run<string | undefined>('readonly', (s) => s.get(key)).then(
					(v) => v ?? null,
					() => null
				),
	set: (key, value) =>
		typeof indexedDB === 'undefined'
			? Promise.resolve()
			: run('readwrite', (s) => s.put(value, key)).then(
					() => undefined,
					() => undefined
				),
	clear: () =>
		typeof indexedDB === 'undefined'
			? Promise.resolve()
			: run('readwrite', (s) => s.clear()).then(
					() => undefined,
					() => undefined
				)
};
