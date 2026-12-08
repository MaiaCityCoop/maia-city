// G (I-153) next and live deploy without waiting on themselves. On 2026-12-08 the next stage took
// 92-105 s and live 66-85 s. Where the seconds went (deploy logs of that day):
// - the function bundle was 39 MB, unminified with an inline source map: a 8 MB upload and a 1-1.4 s
//   cold start; without the map it is 10 MB, a 2 MB upload and starts in about 0.45 s;
// - the deploy job installed Bun twice on live and ran its preparation one step at a time
//   (install, env pull, migrate, bundle), about 18 s before neon deploy started;
// - on next the smoke check met the old version still answering (Neon keeps it up to a minute) and
//   backed off 10 s doubling, about 20 s lost after next already served the commit;
// - next measured its gates only after the smoke check, though measuring needs only the tree.
// Now: no inline map, one Bun, independent preparation in parallel, a 2 s smoke poll, and next
// measures while it waits for the deploy. The limits of G-126 and G-127 stay as they are.
import { expect, test } from 'bun:test';
import { readFileSync, statSync } from 'node:fs';
import { smoke } from '../scripts/smoke';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
/** The text of one composite or workflow step, from its name to the next step. */
const step = (src: string, name: string) => {
	const from = src.indexOf(`name: ${name}`);
	expect(from, `step '${name}'`).toBeGreaterThan(-1);
	const rest = src.slice(from + 1);
	const end = rest.search(/\n\s+- (name|uses|if|id):/);
	return end < 0 ? rest : rest.slice(0, end);
};

test('the function bundle ships without an inline source map', () => {
	const build = read('scripts/build-fn.mjs');
	expect(build).not.toMatch(/sourcemap:\s*(true|'inline'|'both'|'linked'|'external')/);
	// Build it as the deploy does, and look at what would be uploaded.
	const r = Bun.spawnSync(['bun', 'scripts/build-fn.mjs'], {
		cwd: new URL('..', import.meta.url).pathname
	});
	expect(r.exitCode, r.stderr.toString()).toBe(0);
	const bundle = new URL('../dist/fn/index.mjs', import.meta.url).pathname;
	expect(statSync(bundle).size).toBeLessThan(15_000_000);
	expect(readFileSync(bundle, 'utf8')).not.toContain('sourceMappingURL=data:');
}, 60_000);

test('a smoke check that meets the old version looks again within 2 s until the new one answers', async () => {
	const NEW = 'b'.repeat(40);
	let healthCalls = 0;
	const server = Bun.serve({
		port: 0,
		fetch(req) {
			const path = new URL(req.url).pathname;
			if (path === '/health')
				// The old version answers the first five times, as Neon's does after a deploy.
				return Response.json({ ok: true, commit: ++healthCalls > 5 ? NEW : 'a'.repeat(40) });
			if (path === '/mcp')
				return new Response(null, {
					status: 401,
					headers: {
						'www-authenticate': 'Bearer resource_metadata="/.well-known/oauth-protected-resource"'
					}
				});
			return new Response(null, { status: 401 });
		}
	});
	const waits: number[] = [];
	try {
		const failed = await smoke(`http://localhost:${server.port}`, NEW, {
			attempts: 30,
			waitMs: 2_000,
			maxWaitMs: 2_000,
			sleep: async (ms) => void waits.push(ms)
		});
		expect(failed).toEqual([]);
	} finally {
		server.stop(true);
	}
	expect(healthCalls).toBe(6);
	expect(waits).toHaveLength(5);
	expect(Math.max(...waits)).toBeLessThanOrEqual(2_000);
});

test('the deploy prepares in parallel and installs Bun once', () => {
	const action = read('.github/actions/deploy-env/action.yml');
	const deploy = read('.github/workflows/deploy.yml');
	expect(action).not.toContain('oven-sh/setup-bun');
	expect(deploy.match(/oven-sh\/setup-bun/g)?.length).toBe(1);
	expect(deploy).not.toMatch(/if: github\.ref_name == 'live'\n\s+uses: oven-sh\/setup-bun/);
	// The install and the env pull, then the migration and the bundle, each run side by side.
	const prepare = step(action, 'Install and pull branch env');
	expect(prepare).toMatch(/bun install --frozen-lockfile[^\n]*&/);
	expect(prepare).toMatch(/env pull/);
	expect(prepare).toMatch(/\bwait\b/);
	const migrate = step(action, 'Migrate and bundle');
	expect(migrate).toMatch(/api\/migrate\.ts[^\n]*&/);
	expect(migrate).toMatch(/build:fn/);
	expect(migrate).toMatch(/\bwait\b/);
	// The migration still ends before the new code deploys.
	expect(action.indexOf('Migrate and bundle')).toBeLessThan(action.indexOf('Deploy services'));
});

test('next polls its smoke check every 2 s and measures while it waits', () => {
	const runner = read('scripts/gate-runner.ts');
	const next = runner.slice(runner.indexOf("if (pushed === 'next')"));
	const block = next.slice(0, next.indexOf('\n}\n'));
	expect(block).toMatch(/smoke\(ENV_API\.next, SHA, \{[^}]*waitMs: 2_000,\s*maxWaitMs: 2_000/);
	// Measuring starts before next is waited for, and both are awaited before anything is proposed.
	expect(block.indexOf('measureGates()')).toBeGreaterThan(-1);
	expect(block.indexOf('measureGates()')).toBeLessThan(block.indexOf("waitServed('next')"));
});
