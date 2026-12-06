// bun run db:migrate: migrations for the environment in DATABASE_URL / NEON_BRANCH.
import { config } from './config';
import { getAdapters } from './adapters';
import { migrate } from './migrations';

const { db } = getAdapters();
await migrate(db.pool, { accounts: config.isAccountSystem, seed: config.env !== 'live' });
await db.pool.end();
