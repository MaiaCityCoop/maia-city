// Resets an environment's data to the seed (board + role overrides). Never live.
import { readFile } from 'node:fs/promises';
import { config } from './config';
import { pool } from './db';

if (config.isAccountSystem || config.env === 'live') {
	console.error('Refusing to reset live.');
	process.exit(1);
}
await pool.query('TRUNCATE todo, member');
await pool.query(await readFile(new URL('../db/seed.sql', import.meta.url), 'utf8'));
console.log(`${config.env}: data reset to seed`);
await pool.end();
