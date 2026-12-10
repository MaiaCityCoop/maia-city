// Neon Function entry (built by scripts/build-fn.ts into dist/fn/index.mjs).
// Source maps make any crash in Neon's runtime show real file names and lines.
process.setSourceMapsEnabled?.(true);
const { app } = await import('./index');
export default app;
