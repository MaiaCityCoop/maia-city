// I-66: CI's independent checks run side by side in the one required job 'ci'. Each lane is a
// list of package scripts run in order; lanes run in parallel and every lane must pass. Output is
// printed per lane when it ends, so logs do not interleave. Nothing is skipped: the same checks
// as before, only not one after another.
import { inParallel } from './pool';

/** The app build's public settings for CI; only the build sees them, not the tests. */
export const BUILD_ENV = {
	PUBLIC_ENV_NAME: 'ci',
	PUBLIC_API_URL: 'http://localhost:8787',
	PUBLIC_AUTH_URL: 'http://localhost:8788',
	PUBLIC_REALTIME_URL: 'http://localhost',
	PUBLIC_SIGNIN: 'passkey',
	PUBLIC_LIVE_APP_URL: 'http://localhost:5174/'
};
const ENV: Record<string, Record<string, string>> = { build: BUILD_ENV };

export const LANES: string[][] = [
	['lint'],
	// svelte-kit sync writes .svelte-kit: typecheck and the app build share one lane.
	['typecheck', 'build'],
	['check:neon'],
	['test'],
	// Neon Functions run Node 24: bundle the API like Neon does and load it there.
	['build:api', 'test:bundle']
];

async function lane(scripts: string[]) {
	const started = performance.now();
	let log = '';
	for (const s of scripts) {
		const p = Bun.spawn(['bun', 'run', s], {
			stdout: 'pipe',
			stderr: 'pipe',
			env: { ...process.env, ...ENV[s] }
		});
		const [out, err] = await Promise.all([
			new Response(p.stdout).text(),
			new Response(p.stderr).text()
		]);
		const code = await p.exited;
		log += `$ bun run ${s}\n${out}${err}`;
		if (code !== 0) return { scripts, ok: false, log, s: (performance.now() - started) / 1000 };
	}
	return { scripts, ok: true, log, s: (performance.now() - started) / 1000 };
}

if (import.meta.main) {
	const results = await inParallel(LANES, LANES.length, lane);
	for (const r of results) {
		console.log(
			`::group::${r.ok ? 'ok  ' : 'FAIL'} ${r.scripts.join(' -> ')} (${r.s.toFixed(0)} s)`
		);
		console.log(r.log);
		console.log('::endgroup::');
	}
	const failed = results.filter((r) => !r.ok);
	for (const r of failed) console.log(`::error::${r.scripts.join(' -> ')} failed`);
	process.exit(failed.length ? 1 : 0);
}
