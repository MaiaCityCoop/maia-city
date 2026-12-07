// I-27: golden files. The API surface (every op's name, kind, role and input schema, and every
// route) and the hash of every migration are frozen in the repository; the gates compare the
// code against them, so a change to either shows up in the PR's diff. After an intended change:
//   bun scripts/golden.ts --write
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as z from 'zod';

export const SURFACE_FILE = 'test/golden/surface.json';
export const LOCK_FILE = 'db/migrations/lock.json';

/** The API surface as plain JSON, ops and routes sorted. */
export async function surface() {
	const { startLocal } = await import('../api/local');
	const local = await startLocal({
		dataDir: 'memory://',
		apiUrl: 'http://localhost:0',
		filesDir: `/tmp/maia-golden-${process.pid}`
	});
	try {
		const { ops } = await import('../api/ops');
		const app = (await import('../api/index')).default;
		return {
			ops: ops
				.map((o) => ({
					name: o.name,
					kind: o.kind,
					role: o.role,
					mcp: o.mcp !== false,
					input: z.toJSONSchema(o.input)
				}))
				.sort((a, b) => a.name.localeCompare(b.name)),
			routes: [...new Set(app.routes.map((r) => `${r.method} ${r.path}`))].sort()
		};
	} finally {
		await local.stop();
	}
}

/** Every migration file and the BLAKE3 hash of its bytes. */
export function migrationHashes() {
	const out: Record<string, string> = {};
	for (const scope of ['accounts', 'env'])
		for (const f of readdirSync(`db/migrations/${scope}`)
			.filter((f) => f.endsWith('.sql'))
			.sort())
			out[`${scope}/${f}`] = bytesToHex(blake3(readFileSync(`db/migrations/${scope}/${f}`)));
	return out;
}

if (import.meta.main && process.argv.includes('--write')) {
	writeFileSync(SURFACE_FILE, `${JSON.stringify(await surface(), null, '\t')}\n`);
	// The lock only grows: existing entries keep their hash (an edited migration fails its gate).
	const lock = JSON.parse(readFileSync(LOCK_FILE, 'utf8').toString() || '{}') as Record<
		string,
		string
	>;
	for (const [f, h] of Object.entries(migrationHashes())) lock[f] ??= h;
	writeFileSync(LOCK_FILE, `${JSON.stringify(lock, null, '\t')}\n`);
	console.log(`wrote ${SURFACE_FILE} and ${LOCK_FILE}`);
}
