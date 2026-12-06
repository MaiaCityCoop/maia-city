// Applies Better Auth's tables, then the app schema. Run: npm run db:migrate
import { readFile } from 'node:fs/promises';
import { getMigrations } from 'better-auth/db/migration';
import { auth } from './auth';
import { pool } from './db';

const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(auth.options);
console.log(`better-auth: ${toBeCreated.length} tables to create, ${toBeAdded.length} to alter`);
await runMigrations();

const sql = await readFile(new URL('../db/app.sql', import.meta.url), 'utf8');
await pool.query(sql);
console.log('app schema applied');
await pool.end();
