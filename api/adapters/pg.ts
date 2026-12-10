import type pg from 'pg';
import type { Database } from './types';
import { log } from '../log';

export function pgDatabase(pool: pg.Pool): Database {
	// Keep an idle disconnect from crashing the process (what attachDatabasePool does on Neon).
	pool.on('error', (err) => log('error', 'pg.idle_client_error', { error: err }));
	return {
		pool,
		query: async (sql, params) => (await pool.query(sql, params)).rows,
		async transaction(fn) {
			const client = await pool.connect();
			try {
				await client.query('BEGIN');
				const out = await fn({
					query: async (sql, params) => (await client.query(sql, params)).rows
				});
				await client.query('COMMIT');
				return out;
			} catch (e) {
				await client.query('ROLLBACK');
				throw e;
			} finally {
				client.release();
			}
		}
	};
}
