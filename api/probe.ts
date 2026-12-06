// Temporary diagnostic function: starts the account system inside Neon's runtime
// on a non-live branch and reports whether it loads (with the stack if not).
// Remove once live's account system is confirmed healthy.
export default {
	async fetch(): Promise<Response> {
		if (process.env.NEON_BRANCH === 'live') return new Response('not here', { status: 404 });
		process.setSourceMapsEnabled?.(true);
		process.env.AUTH_MODE = 'provider';
		process.env.BETTER_AUTH_SECRET ??= 'probe-only-secret-0123456789abcdef0123456789';
		// Placeholder in Neon's format: the probe never talks to Realtime.
		process.env.NEON_REALTIME_SECRET ??= 'nrt_live_1' + 'A'.repeat(43);
		try {
			await import('./auth');
			return Response.json({ accountSystem: 'loaded' });
		} catch (e) {
			const err = e as Error;
			return Response.json(
				{
					accountSystem: 'failed',
					message: err.message,
					stack: err.stack?.split('\n').slice(0, 25)
				},
				{ status: 500 }
			);
		}
	}
};
