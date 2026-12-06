// The OAuth steps of an agent sign-in (MCP), run on maia.city's /login/ and /consent/.
import { authClient } from './api';

type Redirect = { redirect?: boolean; url?: string };

/** True when this page was opened by live's OAuth flow (it adds a signed query). */
export const isOAuthRequest = () => new URLSearchParams(location.search).has('sig');

/** Follow the URL the OAuth server hands back (consent page, or the agent's callback). */
function follow(data: unknown) {
	const url = (data as Redirect | null)?.url;
	if (!url) throw new Error('The sign-in server did not say where to continue.');
	location.href = url;
}

/** Continue the OAuth flow as the signed-in account. */
export async function continueAs() {
	const res = await authClient.$fetch('/oauth2/continue', {
		method: 'POST',
		body: { selected: true }
	});
	if (res.error) throw new Error(res.error.message ?? 'Could not continue');
	follow(res.data);
}

/** Approve or deny the agent's request. */
export async function decide(accept: boolean) {
	const res = await authClient.$fetch('/oauth2/consent', { method: 'POST', body: { accept } });
	if (res.error) throw new Error(res.error.message ?? 'Could not record your decision');
	follow(res.data);
}

/** The requesting app's public name, for the consent screen. */
export async function clientName(clientId: string): Promise<string> {
	const res = await authClient.$fetch<{ client_name?: string }>('/oauth2/public-client', {
		method: 'GET',
		query: { client_id: clientId }
	});
	return res.data?.client_name || 'An app';
}
