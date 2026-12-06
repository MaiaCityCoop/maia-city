import pg from 'pg';
import { config } from './config';

/** One small pool per isolate (Neon Functions reuse isolates). */
export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 });

// Keep an idle disconnect from crashing the isolate (same job as @neon/functions attachDatabasePool).
pool.on('error', (err) => console.error('[pg] idle client error', err.message));
