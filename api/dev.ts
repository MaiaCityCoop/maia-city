// Local API server: same Hono app the Neon Function runs, on http://localhost:8787.
import { serve } from '@hono/node-server';
import app from './index';

serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 8787) }, (info) =>
	console.log(`API on http://localhost:${info.port}`)
);
