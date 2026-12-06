import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { auth, type Role } from './auth';
import { config } from './config';
import { relayHeaders, relayRequest, relayResponse } from './cookie-relay';
import { todos } from './routes/todos';

export type AppEnv = {
	Variables: { user: { id: string; name: string; role: Role } };
};

const app = new Hono<AppEnv>();

app.use('*', secureHeaders());
app.use(
	'*',
	cors({
		origin: (origin) => (origin === config.appOrigin ? origin : null),
		allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
		allowHeaders: ['content-type', 'x-auth-cookies'],
		exposeHeaders: ['x-auth-set-cookies'],
		maxAge: 600
	})
);

app.get('/health', (c) => c.json({ ok: true, branch: config.branch }));

// Better Auth (passkey sign-up / sign-in / session), with the cookie relay.
app.on(['GET', 'POST'], '/api/auth/*', async (c) =>
	relayResponse(await auth.handler(relayRequest(c.req.raw)))
);

// Everything else is locked: a valid session is required.
app.use('/api/*', async (c, next) => {
	const session = await auth.api.getSession({ headers: relayHeaders(c.req.raw.headers) });
	if (!session) return c.json({ error: 'unauthorized' }, 401);
	const role = (session.user as { role?: string }).role === 'admin' ? 'admin' : 'traveler';
	c.set('user', { id: session.user.id, name: session.user.name, role });
	await next();
});

app.get('/api/me', (c) => c.json(c.get('user')));
app.route('/api/todos', todos);

app.notFound((c) => c.json({ error: 'not_found' }, 404));
app.onError((err, c) => {
	console.error(err);
	return c.json({ error: 'internal' }, 500);
});

export default app;
