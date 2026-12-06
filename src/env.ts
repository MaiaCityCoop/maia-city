import { defineEnvVars } from '@sveltejs/kit/env';

const pub = (description: string) => ({ public: true, static: true, description }) as const;

// Inlined at build time; CI sets them per environment.
export const variables = defineEnvVars({
	PUBLIC_ENV_NAME: pub('Environment: live, next, main, preview/…, localhost'),
	PUBLIC_API_URL: pub("This environment's API (Neon Function)"),
	PUBLIC_AUTH_URL: pub('The account system (the live API)'),
	PUBLIC_REALTIME_URL: pub("This environment's Neon Realtime URL"),
	PUBLIC_SIGNIN: pub(
		'"passkey" (on the Pages site) or "handoff" (localhost borrows a live session)'
	),
	PUBLIC_LIVE_APP_URL: pub('The live app, where localhost hands off sign-in')
});
