import { test, expect, type BrowserContext, type Page } from '@playwright/test';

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
	await page.getByPlaceholder('Your name').fill(name);
	await page.getByRole('button', { name: 'Sign up with passkey' }).click();
	await expect(page.getByText(name)).toBeVisible();
}

/** Localhost has no passkeys: it borrows the live session through the hand-off. */
async function handoff(page: Page) {
	await page.goto(LOCAL);
	await page.getByRole('button', { name: 'Sign in with your Maia City account' }).click();
	await page.getByRole('button', { name: /Continue to http:\/\/localhost:5173/ }).click();
	await expect(page).toHaveURL(new RegExp(`^${LOCAL}/?$`));
}

const run = Date.now().toString(36);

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

	// --- An agent: Alice creates an agent key, an MCP client adds a card in the
	// localhost environment, and it shows up live on her localhost board.
	await alice.goto(LOCAL);
	await alice.getByRole('button', { name: 'Agent keys' }).click();
	await alice.getByRole('button', { name: 'Create agent key' }).click();
	const command = (await alice.locator('pre').textContent()) ?? '';
	const key = command.match(/Bearer (mc_[^"]+)/)?.[1];
	expect(key).toBeTruthy();
	await alice.getByRole('button', { name: 'Board' }).click();
	const mcp = async (body: object) =>
		(
			await fetch('http://localhost:8787/mcp', {
				method: 'POST',
				headers: {
					authorization: `Bearer ${key}`,
					'content-type': 'application/json',
					accept: 'application/json, text/event-stream'
				},
				body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...body })
			})
		).json();
	const agentCard = `Planted by an agent ${run}`;
	const result = await mcp({
		method: 'tools/call',
		params: {
			name: 'execute',
			arguments: { calls: [{ op: 'card.create', input: { title: agentCard } }] }
		}
	});
	expect(result.result.isError).toBeFalsy();
	await expect(alice.getByText(agentCard)).toBeVisible();
	const unauth = await fetch('http://localhost:8787/mcp', { method: 'POST' });
	expect(unauth.status).toBe(401);
	// Bob is a traveler on live; his own agent key is refused (MCP is admins only).
	await bob.goto(LIVE);
	await bob.getByRole('button', { name: 'Agent keys' }).click();
	await bob.getByRole('button', { name: 'Create agent key' }).click();
	const bobKey = ((await bob.locator('pre').textContent()) ?? '').match(/Bearer (mc_[^"]+)/)?.[1];
	const bobMcp = await fetch('http://localhost:8788/mcp', {
		method: 'POST',
		headers: { authorization: `Bearer ${bobKey}`, 'content-type': 'application/json' },
		body: '{}'
	});
	expect(bobMcp.status).toBe(403);

	// --- Delete, sign out, sign back in with the stored passkey (live)
	await alice.goto(LIVE);
	await alice
		.locator('article', { hasText: `${card} v2` })
		.getByRole('button', { name: 'Delete' })
		.click();
	await expect(bob.getByText(`${card} v2`)).toHaveCount(0);
	await alice.getByRole('button', { name: 'Sign out' }).click();
	await alice.getByRole('button', { name: 'Sign in with passkey' }).click();
	await expect(alice.locator('strong.admin')).toBeVisible();
});
