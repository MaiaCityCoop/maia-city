// Resets the *localhost* Neon branch for e2e: a fresh local account system
// ("first account = admin") and a freshly seeded board. Refuses any other branch.
import { readFile } from 'node:fs/promises';
import pg from 'pg';

if (process.env.NEON_BRANCH !== 'localhost') {
	console.error(`Refusing to reset branch "${process.env.NEON_BRANCH}" (only "localhost").`);
	process.exit(1);
}
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await pool.query(
	'TRUNCATE todo, member, account_role, "user", session, account, verification, passkey, jwks, "rateLimit" CASCADE'
);
await pool.query(await readFile(new URL('../db/seed.sql', import.meta.url), 'utf8'));
console.log('localhost branch reset and seeded');
await pool.end();
