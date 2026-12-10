// I-289: one transaction for an op's reads and writes. Inside one, ctx.db runs on the transaction,
// and a nested call joins it: a second transaction would wait for this one to end (PGlite runs one
// at a time), so it would never come.
import type { Database } from '../adapters';
import type { OpContext } from './registry';

const open = new WeakSet<Database>();

/** Whether ctx.db is a transaction's. */
export const inTransaction = (ctx: OpContext) => open.has(ctx.db);

/** Runs fn with a ctx whose db is one transaction (the adapter's): a failed write leaves nothing. */
export function transaction<T>(ctx: OpContext, fn: (ctx: OpContext) => Promise<T>) {
	if (inTransaction(ctx)) return fn(ctx);
	return ctx.db.transaction((t) => {
		const db: Database = {
			pool: ctx.db.pool,
			query: t.query,
			transaction: (inner) => inner(t)
		};
		open.add(db);
		return fn({ ...ctx, db });
	});
}

/**
 * I-289: the advisory lock key of an intent's claim. Edits hold it shared for their transaction,
 * intent.claim exclusively, so a claim waits for the edits under way and none starts during it.
 */
export const CLAIM_LOCK = (param: string) => `hashtextextended('claim:' || ${param}, 0)`;

/**
 * I-350: fn in one transaction that holds key's advisory lock until it ends; busy's answer, at once,
 * while another transaction holds it. For a count that must not change between reading and acting.
 */
export function alone<T>(ctx: OpContext, key: string, fn: (ctx: OpContext) => Promise<T>, busy: T) {
	return transaction(ctx, async (t) => {
		const [lock] = await t.db.query<{ held: boolean }>(
			'SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS held',
			[key]
		);
		return lock?.held ? fn(t) : busy;
	});
}
