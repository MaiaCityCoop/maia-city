// Wipes users and cards on the *localhost* Neon branch so e2e starts from "first user = admin".
// Refuses to run against any other branch.
import pg from 'pg';

if (process.env.NEON_BRANCH !== 'localhost') {
	console.error(`Refusing to reset branch "${process.env.NEON_BRANCH}" (only "localhost").`);
	process.exit(1);
}
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await pool.query(
	'TRUNCATE todo, "user", session, account, verification, passkey, "rateLimit" CASCADE'
);
console.log('localhost branch reset');
await pool.end();
