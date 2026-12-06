import type pg from 'pg';
import type { Database } from './types';

export function pgDatabase(pool: pg.Pool): Database {
	// Keep an idle disconnect from crashing the process (what attachDatabasePool does on Neon).
	pool.on('error', (err) => console.error('[pg] idle client error', err.message));
	return {
		pool,
		query: async (sql, params) => (await pool.query(sql, params)).rows
	};
}
