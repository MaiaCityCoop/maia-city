import { defineEnvVars } from '@sveltejs/kit/env';

// Inlined at build time: CI sets these per environment (localhost / next / prod).
export const variables = defineEnvVars({
	PUBLIC_API_URL: { public: true, static: true, description: 'Neon Function (API) base URL' },
	PUBLIC_REALTIME_URL: { public: true, static: true, description: 'Neon Realtime Live SQL URL' }
});
