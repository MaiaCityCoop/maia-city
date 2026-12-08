// I-97: a local brain for the brain gates. Boots PGlite with every migration, runs ops as two
// different agents of the one shared brain, and reaches the tables for setting up time.
import { afterAll, beforeAll } from 'bun:test';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const ada = {
	id: 'u-ada',
	name: 'Ada',
	role: 'admin',
	liveRole: 'admin',
	agent: true,
	client: 'Claude Code',
	session: 's-ada'
};
export const bob = { ...ada, id: 'u-bob', name: 'Bob', client: 'Codex', session: 's-bob' };

export type Brain = {
	run: (name: string, input?: object, user?: object) => Promise<any>;
	sql: (q: string, p?: unknown[]) => Promise<any[]>;
};

/** Starts a fresh local environment for this file and returns its op runner and SQL. */
export function useBrain(tag: string): Brain {
	let ops: any;
	let db: any;
	let stop = async () => {};
	beforeAll(async () => {
		const { startLocal } = await import('../../api/local');
		stop = (
			await startLocal({
				dataDir: 'memory://',
				apiUrl: 'http://localhost:0',
				filesDir: `/tmp/maia-brain-${tag}-${process.pid}`
			})
		).stop;
		ops = await import('../../api/ops');
		db = (await import('../../api/adapters')).getAdapters().db;
	});
	afterAll(() => stop());
	return {
		run: (name, input = {}, user = ada) => ops.runOp(name, input, user),
		sql: (q, p = []) => db.query(q, p)
	};
}

/** Today and the n days before it, as YYYY-MM-DD, oldest first. */
export const days = (n: number, end = new Date()) =>
	Array.from({ length: n + 1 }, (_, i) =>
		new Date(end.getTime() - (n - i) * 86_400_000).toISOString().slice(0, 10)
	);
