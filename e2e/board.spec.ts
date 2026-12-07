import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { discoverOAuthServerInfo } from '@modelcontextprotocol/sdk/client/auth.js';

const LIVE = 'http://localhost:5174'; // local stand-in for the live account system
const LOCAL = 'http://localhost:5173'; // an environment without accounts of its own

/** A browser context with a CDP virtual authenticator, so passkeys work headlessly. */
async function newUser(context: BrowserContext): Promise<Page> {
	const page = await context.newPage();
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			automaticPresenceSimulation: true
		}
	});
	return page;
}

async function signUp(page: Page, name: string) {
	await page.goto(LIVE);
	// Visitors land on the waitlist page; joining opens the sign-up.
	await expect(page.getByRole('heading', { name: /We build the world/ })).toBeVisible();
	await page.getByRole('button', { name: 'Join the waitlist' }).click();
	await page.getByPlaceholder('Your name').fill(name);
	await page.getByRole('button', { name: 'Claim my place' }).click();
	await expect(page.getByText(name)).toBeVisible();
}

/** Localhost has no passkeys: it borrows the live session through the hand-off. */
async function handoff(page: Page) {
	await page.goto(LOCAL);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await page.getByRole('button', { name: 'Sign in on Maia City' }).click();
	await page.getByRole('button', { name: /Continue to http:\/\/localhost:5173/ }).click();
	await expect(page).toHaveURL(new RegExp(`^${LOCAL}/?$`));
}

const run = Date.now().toString(36);

const mcpInit = (token: string, body: object): RequestInit => ({
	method: 'POST',
	headers: {
		authorization: `Bearer ${token}`,
		'content-type': 'application/json',
		accept: 'application/json, text/event-stream'
	},
	body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...body })
});
const mcpCall = async (url: string, token: string, body: object) =>
	(await fetch(url, mcpInit(token, body))).json();

/**
 * What an MCP client does: discover live from the MCP's resource metadata, register
 * itself, send the user through authorize (login + consent on the live app), and
 * exchange the code for an access token bound to `resource`.
 */
async function agentToken(page: Page, resource: string): Promise<string> {
	const challenge = await fetch(resource, { method: 'POST' });
	const metadataUrl = challenge.headers
		.get('www-authenticate')!
		.match(/resource_metadata="([^"]+)"/)![1];
	const prm = await (await fetch(metadataUrl)).json();
	const as = await (
		await fetch(`${prm.authorization_servers[0]}/.well-known/oauth-authorization-server`)
	).json();

	const redirectUri = 'http://localhost:9/callback';
	const client = await (
		await fetch(as.registration_endpoint, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				client_name: 'E2E Agent',
				redirect_uris: [redirectUri],
				token_endpoint_auth_method: 'none',
				grant_types: ['authorization_code', 'refresh_token'],
				response_types: ['code']
			})
		})
	).json();

	const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
	const challengeHash = Buffer.from(
		await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
	).toString('base64url');
	const authorize = new URL(as.authorization_endpoint);
	for (const [k, v] of Object.entries({
		response_type: 'code',
		client_id: client.client_id,
		redirect_uri: redirectUri,
		code_challenge: challengeHash,
		code_challenge_method: 'S256',
		state: 'e2e',
		scope: 'openid profile offline_access',
		resource
	}))
		authorize.searchParams.set(k, v);

	// The browser part: login (already signed in → one click), then consent.
	// Answer the callback ourselves: an unreachable redirect would leave an error page that
	// races the test's next navigation.
	await page.route(`${redirectUri}**`, (route) => route.fulfill({ body: 'ok' }));
	const callback = page.waitForRequest((r) => r.url().startsWith(redirectUri), { timeout: 30_000 });
	await page.goto(authorize.href);
	await page.getByRole('button', { name: /^Continue as / }).click();
	await page.getByRole('button', { name: 'Allow' }).click();
	const code = new URL((await callback).url()).searchParams.get('code')!;

	const tokenRes = await (
		await fetch(as.token_endpoint, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				grant_type: 'authorization_code',
				code,
				redirect_uri: redirectUri,
				client_id: client.client_id,
				code_verifier: verifier,
				resource
			})
		})
	).json();
	if (!tokenRes.access_token) throw new Error(`token exchange failed: ${JSON.stringify(tokenRes)}`);
	return tokenRes.access_token;
}

test('one account system, roles per environment, live board, storage', async ({ browser }) => {
	// --- Accounts (live): first account is admin, the next a traveler
	const alice = await newUser(await browser.newContext());
	await signUp(alice, `Alice-${run}`);
	await expect(alice.locator('strong.admin')).toBeVisible();
	await expect(alice.getByText('● live')).toBeVisible();
	await expect(alice.getByText('Found Maia City')).toBeVisible(); // seed data

	const bob = await newUser(await browser.newContext());
	await signUp(bob, `Bob-${run}`);
	await expect(bob.locator('strong.traveler')).toBeVisible();
	await expect(bob.getByText('read only')).toBeVisible();
	await expect(bob.getByPlaceholder('New task')).toHaveCount(0);

	// --- CRUD by the admin, seen live by the traveler
	const card = `Build the city ${run}`;
	await alice.getByPlaceholder('New task').fill(card);
	await alice.getByRole('button', { name: 'Add' }).click();
	const aliceCard = alice.locator('article', { hasText: card });
	await expect(aliceCard).toBeVisible();
	await expect(bob.locator('article', { hasText: card }).getByRole('button')).toHaveCount(0);

	await aliceCard.getByRole('button', { name: 'Move right' }).click();
	await expect(bob.locator('section', { hasText: 'Doing' }).getByText(card)).toBeVisible();
	await aliceCard.getByRole('button', { name: 'Edit' }).click();
	const editInput = alice.locator('article form input');
	await editInput.fill(`${card} v2`);
	await editInput.press('Enter');
	await expect(bob.getByText(`${card} v2`)).toBeVisible();

	// --- Object storage: admin attaches, traveler downloads via presigned URL
	const card2 = alice.locator('article', { hasText: `${card} v2` });
	await card2.locator('input[type=file]').setInputFiles({
		name: 'plan.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from(`hello from ${run}`)
	});
	await expect(bob.getByRole('button', { name: '📎 plan.txt' })).toBeVisible();
	const popup = bob.waitForEvent('popup');
	await bob.getByRole('button', { name: '📎 plan.txt' }).click();
	const file = await popup;
	await file.waitForLoadState();
	expect(await file.content()).toContain(`hello from ${run}`);
	await file.close();

	// --- Storage test upload: admins only
	await expect(bob.getByText('Test upload')).toHaveCount(0);
	await alice.locator('.test-upload input[type=file]').setInputFiles({
		name: 'probe.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from(`storage works ${run}`)
	});
	const link = alice.getByRole('link', { name: 'download (60 s)' });
	await expect(link).toBeVisible();
	const stored = await fetch((await link.getAttribute('href'))!);
	expect(await stored.text()).toBe(`storage works ${run}`);

	// --- Traveler can't write, even calling the API directly
	const status = await bob.evaluate(async () => {
		const AUTH = 'http://localhost:8788';
		const jar = JSON.parse(localStorage.getItem(`maia-auth:${AUTH}`) ?? '{}');
		const cookies = Object.entries(jar)
			.map(([k, v]) => `${k}=${v}`)
			.join('; ');
		const { token } = await (
			await fetch(`${AUTH}/api/auth/token`, { headers: { 'x-auth-cookies': cookies } })
		).json();
		const res = await fetch(`${AUTH}/api/todos`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
			body: JSON.stringify({ title: 'sneaky' })
		});
		return res.status;
	});
	expect(status).toBe(403);

	// --- Localhost environment: same accounts via hand-off, roles mirror live
	await handoff(alice);
	await expect(alice.getByText('localhost', { exact: true })).toBeVisible();
	await expect(alice.locator('strong.admin')).toBeVisible();
	await handoff(bob);
	await expect(bob.locator('strong.traveler')).toBeVisible();

	// Admin raises Bob to admin in this environment only
	await alice.reload();
	await alice.getByRole('button', { name: 'Members' }).click();
	await alice.getByLabel(`Role for Bob-${run}`).selectOption('admin');
	await bob.reload();
	await expect(bob.locator('strong.admin')).toBeVisible();
	await bob.goto(LIVE);
	await expect(bob.locator('strong.traveler')).toBeVisible(); // still traveler on live

	// --- An agent signs in the way Claude does (OAuth + PKCE, approved with Alice's passkey
	// session on the live app), then adds a card through the localhost MCP; it shows up live.
	const agentCard = `Planted by an agent ${run}`;
	const token = await agentToken(alice, 'http://localhost:8787/mcp');
	const result = await mcpCall('http://localhost:8787/mcp', token, {
		method: 'tools/call',
		params: {
			name: 'execute',
			arguments: { calls: [{ op: 'card.create', input: { title: agentCard } }] }
		}
	});
	expect(result.result.isError).toBeFalsy();
	await alice.goto(LOCAL);
	await expect(alice.getByText(agentCard)).toBeVisible();

	// The official MCP client library (what Claude Code builds on) discovers live too.
	const info = await discoverOAuthServerInfo('http://localhost:8787/mcp');
	expect(info.authorizationServerUrl).toBe('http://localhost:8788');
	expect(info.authorizationServerMetadata?.registration_endpoint).toContain('/oauth2/register');

	// Without a token the MCP points the client at live's sign-in (RFC 9728).
	const unauth = await fetch('http://localhost:8787/mcp', { method: 'POST' });
	expect(unauth.status).toBe(401);
	expect(unauth.headers.get('www-authenticate')).toContain('oauth-protected-resource');
	// A token for one environment's MCP is refused by another.
	expect((await fetch('http://localhost:8788/mcp', mcpInit(token, {}))).status).toBe(401);

	// Bob is a traveler on live: his agent gets a token, but the MCP refuses him (admins only).
	const bobToken = await agentToken(bob, 'http://localhost:8788/mcp');
	expect((await fetch('http://localhost:8788/mcp', mcpInit(bobToken, {}))).status).toBe(403);

	// --- Delete, sign out, sign back in with the stored passkey (live)
	await alice.goto(LIVE);
	await alice
		.locator('article', { hasText: `${card} v2` })
		.getByRole('button', { name: 'Delete' })
		.click();
	await expect(bob.getByText(`${card} v2`)).toHaveCount(0);
	await alice.getByRole('button', { name: 'Sign out' }).click();
	await alice.getByRole('button', { name: 'Sign in', exact: true }).click();
	await alice.getByRole('button', { name: 'Sign in with this device' }).click();
	await expect(alice.locator('strong.admin')).toBeVisible();
});
