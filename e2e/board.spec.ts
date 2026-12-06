import { test, expect, type BrowserContext, type Page } from '@playwright/test';

/** A browser context with a CDP virtual authenticator, so passkeys work headlessly. */
async function withPasskeys(context: BrowserContext, page: Page) {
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
}

async function signUp(page: Page, name: string) {
	await page.goto('/');
	await page.getByPlaceholder('Your name').fill(name);
	await page.getByRole('button', { name: 'Sign up with passkey' }).click();
	await expect(page.getByText(name)).toBeVisible();
}

const run = Date.now().toString(36);

test('passkeys, roles, live board, storage', async ({ browser }) => {
	// Admin (first user on a fresh branch)
	const adminCtx = await browser.newContext();
	const admin = await adminCtx.newPage();
	await withPasskeys(adminCtx, admin);
	await signUp(admin, `Alice-${run}`);
	await expect(admin.locator('strong.admin')).toBeVisible();
	await expect(admin.getByText('● live')).toBeVisible();

	// Create
	const card = `Build the city ${run}`;
	await admin.getByPlaceholder('New task').fill(card);
	await admin.getByRole('button', { name: 'Add' }).click();
	const adminCard = admin.locator('article', { hasText: card });
	await expect(adminCard).toBeVisible();

	// Traveler (second user) sees it live, read-only
	const travCtx = await browser.newContext();
	const trav = await travCtx.newPage();
	await withPasskeys(travCtx, trav);
	await signUp(trav, `Bob-${run}`);
	await expect(trav.locator('strong.traveler')).toBeVisible();
	await expect(trav.getByText('read only')).toBeVisible();
	await expect(trav.getByPlaceholder('New task')).toHaveCount(0);
	const travCard = trav.locator('article', { hasText: card });
	await expect(travCard).toBeVisible();
	await expect(travCard.getByRole('button')).toHaveCount(0);

	// Update (move + rename) by admin → traveler sees it without reload (Realtime)
	await adminCard.getByRole('button', { name: 'Move right' }).click();
	await expect(trav.locator('section', { hasText: 'Doing' }).getByText(card)).toBeVisible();
	await adminCard.getByRole('button', { name: 'Edit' }).click();
	const editInput = admin.locator('article form input');
	await editInput.fill(`${card} v2`);
	await editInput.press('Enter');
	await expect(trav.getByText(`${card} v2`)).toBeVisible();

	// Object storage: admin attaches, traveler downloads via presigned URL
	const card2 = admin.locator('article', { hasText: `${card} v2` });
	await card2.locator('input[type=file]').setInputFiles({
		name: 'plan.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from(`hello from ${run}`)
	});
	await expect(trav.getByRole('button', { name: '📎 plan.txt' })).toBeVisible();
	const popup = trav.waitForEvent('popup');
	await trav.getByRole('button', { name: '📎 plan.txt' }).click();
	const file = await (await popup).waitForLoadState().then(async () => (await popup).content());
	expect(file).toContain(`hello from ${run}`);

	// Traveler can't write, even calling the API directly
	const status = await trav.evaluate(async () => {
		const { api } = await import('/src/lib/api.ts');
		const res = await api('/api/todos', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ title: 'sneaky' })
		});
		return res.status;
	});
	expect(status).toBe(403);

	// Delete → disappears for traveler live
	await card2.getByRole('button', { name: 'Delete' }).click();
	await expect(trav.getByText(`${card} v2`)).toHaveCount(0);

	// Sign out, then sign back in with the stored passkey
	await admin.getByRole('button', { name: 'Sign out' }).click();
	await expect(admin.getByRole('button', { name: 'Sign in with passkey' })).toBeVisible();
	await admin.getByRole('button', { name: 'Sign in with passkey' }).click();
	await expect(admin.locator('strong.admin')).toBeVisible();
});
