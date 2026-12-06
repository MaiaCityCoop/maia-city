// Neon Function entry (built by scripts/build-fn.mjs into dist/fn/index.mjs).
// Source maps make any crash in Neon's runtime show real file names and lines.
process.setSourceMapsEnabled?.(true);
const { default: app } = await import('./index');
export default app;
