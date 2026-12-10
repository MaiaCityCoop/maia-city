// I-289: one transaction for an op's reads and writes. Inside one, ctx.db runs on the transaction's
// own client, and a nested call reuses it: on PGlite a second connection waits until the
// transaction ends (pglite-socket runs only the open transaction's queries), so it would never come.
import type { Database } from '../adapters/types';
import type { OpContext } from './registry';

const open = new WeakSet<Database>();

/** Whether ctx.db is a transaction's client. */
export const inTransaction = (ctx: OpContext) => open.has(ctx.db);

/** Runs fn with a ctx whose db is one transaction: a failed write leaves nothing. */
export async function transaction<T>(ctx: OpContext, fn: (ctx: OpContext) => Promise<T>) {
	if (inTransaction(ctx)) return fn(ctx);
	const client = await ctx.db.pool.connect();
	const db: Database = {
		pool: ctx.db.pool,
		query: async (sql, params) => (await client.query(sql, params)).rows
	};
	open.add(db);
	try {
		await client.query('BEGIN');
		const out = await fn({ ...ctx, db });
		await client.query('COMMIT');
		return out;
	} catch (e) {
		await client.query('ROLLBACK');
		throw e;
	} finally {
		client.release();
	}
}

/**
 * I-289: the advisory lock key of an intent's claim. Edits hold it shared for their transaction,
 * intent.claim exclusively, so a claim waits for the edits under way and none starts during it.
 */
export const CLAIM_LOCK = (param: string) => `hashtextextended('claim:' || ${param}, 0)`;
