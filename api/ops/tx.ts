// One transaction helper for every op (rule 12 of I-175, I-181): several writes that belong together
// run in tx(ctx, async (q) => ...), so a failure between them leaves none.
// gates/arch/writes-outside-tx.ts counts functions that write more than once outside it.
import type { OpContext } from './registry';

/** A query inside one transaction. */
export type Q = <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>;

/** Runs fn in one transaction: a failed write leaves nothing. */
export async function tx<T>(ctx: OpContext, fn: (q: Q) => Promise<T>): Promise<T> {
	const client = await ctx.db.pool.connect();
	const q: Q = async (sql, params) => (await client.query(sql, params)).rows;
	try {
		await client.query('BEGIN');
		const out = await fn(q);
		await client.query('COMMIT');
		return out;
	} catch (e) {
		await client.query('ROLLBACK');
		throw e;
	} finally {
		client.release();
	}
}
