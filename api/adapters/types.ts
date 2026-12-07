/**
 * The only places where environments differ. Everything else (ops, routes,
 * MCP, UI) depends on these interfaces, never on an implementation.
 *
 *              Neon (live, next)                 PGlite (local, sessions, CI)
 *  Database    Neon Postgres via pg              PGlite via its Postgres socket
 *  LiveQueries Neon Realtime (sealed queries)    PGlite live queries over SSE
 *  FileStore   Neon Object Storage (S3)          a folder on disk
 *  Accounts    Better Auth's tables on live       none (unless run as the account system)
 */
import type pg from 'pg';

export interface Database {
	/** Shared pool: ops use query(); Better Auth and migrations use pool. */
	pool: pg.Pool;
	query<Row extends pg.QueryResultRow = Record<string, unknown>>(
		sql: string,
		params?: unknown[]
	): Promise<Row[]>;
}

/** A read-only, deterministic SQL query that a browser may subscribe to. */
export type LiveQuery = { sql: string; params: unknown[] };

/** What the client needs to subscribe; opaque to everything but src/lib/live. */
export type LiveHandle =
	{ kind: 'neon'; sealed: unknown } | { kind: 'stream'; url: string; expiresAt: number };

export interface LiveQueries {
	expose(query: LiveQuery): Promise<LiveHandle>;
}

export interface FileStore {
	put(key: string, body: Uint8Array, contentType: string): Promise<void>;
	/** The stored bytes, or null if there are none under this key. */
	get(key: string): Promise<Uint8Array | null>;
	/** A URL anyone holding it can download from until it expires. */
	downloadUrl(key: string, expiresInSeconds: number): Promise<string>;
}

/** Accounts (I-41): only the account system (live) has them. */
export interface Accounts {
	/** Deletes the account and everything that hangs off it; false where there is none. */
	remove(id: string): Promise<boolean>;
}

export type Adapters = { db: Database; live: LiveQueries; files: FileStore; accounts: Accounts };
