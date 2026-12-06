// npm run db:migrate. Account system (live): Better Auth tables + account roles.
// Every environment: its own schema. Non-live environments: seed data.
import { readFile } from 'node:fs/promises';
import { config } from './config';
import { pool } from './db';

const sql = (name: string) => readFile(new URL(`../db/${name}`, import.meta.url), 'utf8');

if (config.isAccountSystem) {
	const { getMigrations } = await import('better-auth/db/migration');
	const { auth } = await import('./auth');
	const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(auth.options);
	console.log(`accounts: ${toBeCreated.length} tables to create, ${toBeAdded.length} to alter`);
	await runMigrations();
	await pool.query(await sql('accounts.sql'));
	console.log('accounts schema applied');
}

await pool.query(await sql('env.sql'));
console.log(`env schema applied (${config.env})`);

if (config.env !== 'live') {
	await pool.query(await sql('seed.sql'));
	console.log('seed data applied');
}
await pool.end();
