// Builds the Neon Function bundles we deploy (neon.ts uses bundler: "none"):
// unminified, with inline source maps, so the smoke test loads exactly what ships.
import { build } from 'esbuild';

const banner =
	"import{createRequire as ___cr}from'module';import{fileURLToPath as ___f}from'url';import{dirname as ___d}from'path';const require=___cr(import.meta.url);const __filename=___f(import.meta.url);const __dirname=___d(__filename);";

for (const [entry, out] of [
	['api/fn.ts', 'dist/fn/index.mjs'],
	['api/probe.ts', 'dist/probe/index.mjs']
]) {
	await build({
		entryPoints: [entry],
		outfile: out,
		bundle: true,
		format: 'esm',
		platform: 'node',
		target: 'node24',
		sourcemap: 'inline',
		external: ['pg-native'],
		banner: { js: banner },
		logLevel: 'error'
	});
	console.log(`built ${out}`);
}
