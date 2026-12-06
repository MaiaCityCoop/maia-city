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
