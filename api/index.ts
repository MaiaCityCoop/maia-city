import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { config } from './config';
import { relayRequest, relayResponse } from './cookie-relay';
import { requireUser, type AppEnv } from './identity';
import { members } from './routes/members';
import { todos } from './routes/todos';

const app = new Hono<AppEnv>();

app.use('*', secureHeaders());
app.use(
	'*',
	cors({
		origin: (origin, c) => (config.isAllowedOrigin(origin, c.req.path) ? origin : null),
		allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
		allowHeaders: ['content-type', 'authorization', 'x-auth-cookies'],
		exposeHeaders: ['x-auth-set-cookies'],
		maxAge: 600
	})
);

app.get('/health', (c) =>
	c.json({
		ok: true,
		env: config.env,
		accountSystem: config.isAccountSystem,
		authUrl: config.authUrl
	})
);

// Accounts and passkeys exist only in the account system (live).
if (config.isAccountSystem) {
	const { auth } = await import('./auth');
	app.on(['GET', 'POST'], '/api/auth/*', async (c) =>
		relayResponse(await auth.handler(relayRequest(c.req.raw)))
	);
}

// Everything else is locked: a valid live-account JWT is required, and a browser
// request must come from an origin allowed for this path (CORS only covers reads).
app.use('/api/*', async (c, next) => {
	const origin = c.req.header('origin');
	if (origin && !config.isAllowedOrigin(origin, c.req.path))
		return c.json({ error: 'forbidden_origin' }, 403);
	await next();
});
app.use('/api/*', requireUser);
app.get('/api/me', (c) => c.json({ ...c.get('user'), env: config.env }));
app.route('/api/members', members);
app.route('/api/todos', todos);

app.notFound((c) => c.json({ error: 'not_found' }, 404));
app.onError((err, c) => {
	console.error(err);
	return c.json({ error: 'internal' }, 500);
});

export default app;
