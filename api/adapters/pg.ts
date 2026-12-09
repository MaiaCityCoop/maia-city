import type pg from 'pg';
import type { Database } from './types';
import { log } from '../log';

export function pgDatabase(pool: pg.Pool): Database {
	// Keep an idle disconnect from crashing the process (what attachDatabasePool does on Neon).
	pool.on('error', (err) => log('error', 'pg.idle_client_error', { error: err }));
	return {
		pool,
		query: async (sql, params) => (await pool.query(sql, params)).rows
	};
}
