// Boots the PGlite environment (dev server, tests): database, socket, adapters, migrations.
// Must run before anything imports ./config, because config reads the environment on import.
import { mkdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { live } from '@electric-sql/pglite/live';
import { vector } from '@electric-sql/pglite-pgvector';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

export async function startLocal(opts: {
	dataDir: string;
	apiUrl: string;
	filesDir: string;
	log?: (m: string) => void;
}) {
	if (!opts.dataDir.startsWith('memory://')) await mkdir(opts.dataDir, { recursive: true });
	const pglite = await PGlite.create({ dataDir: opts.dataDir, extensions: { live, vector } });
	const socket = new PGLiteSocketServer({
		db: pglite,
		port: 0,
		host: '127.0.0.1',
		maxConnections: 8
	});
	await socket.start();

	process.env.MAIA_DB = 'pglite';
	process.env.NEON_BRANCH ??= 'localhost';
	process.env.API_URL ??= opts.apiUrl;
	process.env.DATABASE_URL = `postgresql://postgres:postgres@${socket.getServerConn()}/postgres?sslmode=disable`;

	const { setAdapters, getAdapters } = await import('./adapters');
	const { pgliteAdapters } = await import('./adapters/pglite');
	setAdapters(
		pgliteAdapters({
			pglite,
			databaseUrl: process.env.DATABASE_URL,
			apiUrl: process.env.API_URL,
			filesDir: opts.filesDir
		})
	);
	const { config } = await import('./config');
	const { migrate } = await import('./migrations');
	await migrate(getAdapters().db.pool, {
		accounts: config.isAccountSystem,
		seed: true,
		log: opts.log ?? (() => {})
	});

	return {
		pglite,
		adapters: getAdapters(),
		async stop() {
			await getAdapters().db.pool.end();
			await socket.stop();
			await pglite.close();
		}
	};
}
