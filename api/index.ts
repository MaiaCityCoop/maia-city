import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { getAdapters } from './adapters';
import { config } from './config';
import { relayRequest, relayResponse } from './cookie-relay';
import { requireUser, resolveUser, type AppEnv } from './identity';
import { OpError } from './ops';
import { members } from './routes/members';
import { storage } from './routes/storage';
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

/** Set when the account system fails to start: the API stays up, sign-in answers 503. */
let accountSystemError: string | undefined;

app.get('/health', (c) =>
	c.json(
		{
			ok: !accountSystemError,
			env: config.env,
			accountSystem: config.isAccountSystem,
			authUrl: config.authUrl,
			...(accountSystemError ? { accountSystemError } : {})
		},
		accountSystemError ? 503 : 200
	)
);

/** Starts Better Auth; any failure is logged with its full stack instead of killing the function. */
export async function startAccountSystem(): Promise<typeof import('./auth') | null> {
	try {
		return await import('./auth');
	} catch (e) {
		accountSystemError = e instanceof Error ? e.message : String(e);
		console.error('[account system] failed to start:', e instanceof Error ? e.stack : e);
		return null;
	}
}

// Accounts and passkeys exist only in the account system (live).
const accounts = config.isAccountSystem ? await startAccountSystem() : null;
if (config.isAccountSystem && !accounts) {
	app.all('/api/auth/*', (c) => c.json({ error: 'account_system_unavailable' }, 503));
}
if (accounts) {
	const { auth } = accounts;
	app.on(['GET', 'POST'], '/api/auth/*', async (c) =>
		relayResponse(await auth.handler(relayRequest(c.req.raw)))
	);
	// Server to server: an environment exchanges an agent key for a short-lived JWT.
	app.post('/agent/token', async (c) => {
		const key = c.req.header('x-api-key') ?? '';
		const verified = await auth.api.verifyApiKey({ body: { key } }).catch(() => null);
		const userId = verified?.valid ? verified.key?.referenceId : null;
		if (!userId) return c.json({ error: 'unauthorized' }, 401);
		const { accountRole } = accounts;
		const [user] = await getAdapters().db.query<{ name: string }>(
			'SELECT name FROM "user" WHERE id = $1',
			[userId]
		);
		if (!user) return c.json({ error: 'unauthorized' }, 401);
		const { token } = await auth.api.signJWT({
			body: {
				payload: { sub: userId, name: user.name, role: await accountRole(userId), agent: true }
			}
		});
		return c.json({ token });
	});
}

// PGlite only: live-query streams and signed file downloads (capability URLs, no JWT).
app.get('/live/:id', (c) => {
	const live = getAdapters().live as { stream?: (id: string) => Response | null };
	return live.stream?.(c.req.param('id')) ?? c.json({ error: 'not_found' }, 404);
});
app.get('/files/*', async (c) => {
	const files = getAdapters().files as { serve?: (req: Request) => Promise<Response | null> };
	return (await files.serve?.(c.req.raw)) ?? c.json({ error: 'not_found' }, 404);
});

// MCP for agents: same accounts (JWT or agent key), same ops; admins only.
app.all('/mcp', async (c) => {
	const user = await resolveUser(c.req.header('authorization'));
	if (!user)
		return c.json({ error: 'unauthorized' }, 401, {
			'www-authenticate': 'Bearer realm="maia-city", error="invalid_token"'
		});
	// Agents act with the caller's role here, and only admins get MCP at all.
	if (user.role !== 'admin')
		return c.json({ error: 'forbidden', reason: 'MCP is for admins only' }, 403);
	// Loaded on first use: the MCP SDK evaluates zod schemas at import time, which breaks
	// when bundled ahead of zod itself (function_load_failed on Neon).
	const { handleMcp } = await import('./mcp');
	return handleMcp(c.req.raw, user);
});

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
app.route('/api/storage', storage);

app.notFound((c) => c.json({ error: 'not_found' }, 404));
app.onError((err, c) => {
	if (err instanceof OpError) return c.json({ error: err.code }, err.status);
	console.error(err);
	return c.json({ error: 'internal' }, 500);
});

export default app;
