// I-159: a fresh traveler lands on the journey at level 1 and never sees a checkout before level
// 3: not on the journey, not on the membership (which names the next step instead), not on the
// game screen, whose "Become a citizen" leads back to the journey.
import { test, expect, type Browser, type Page } from '@playwright/test';

const LIVE = 'http://localhost:5174'; // local stand-in for the live account system
const run = Date.now().toString(36);

/** A signed-up person on live, with a virtual passkey authenticator. */
async function signUp(browser: Browser, name: string): Promise<Page> {
	const context = await browser.newContext();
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
	await page.goto(LIVE);
	await page.getByRole('button', { name: 'Join the waitlist' }).click();
	await page.getByPlaceholder('Your name').fill(name);
	await page.getByRole('button', { name: 'Claim my place' }).click();
	await expect(page.getByRole('button', { name: `Account: ${name}` })).toBeVisible();
	return page;
}

test('fresh traveler never sees a checkout before level 3', async ({ browser }) => {
	// The first account on a fresh live is an admin; make sure ours is a traveler.
	await signUp(browser, `First-${run}`);
	const page = await signUp(browser, `Fresh-${run}`);
	// I-195: the traveler has the pill too: home, and the account with their role.
	await expect(page.getByRole('navigation', { name: 'Quick' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Talk to avenMAIA' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'avenMAIA (admins only)' })).toBeDisabled();
	await page.getByRole('button', { name: /^Account: / }).click();
	await expect(
		page.getByRole('menu', { name: 'Account' }).locator('strong.traveler')
	).toBeVisible();
	await page.keyboard.press('Escape');

	const level1 = page.getByRole('heading', { name: 'Level 1 · Traveler' });
	const checkout = page.getByRole('button', { name: /^Become a citizen(:|$)/ });
	await expect(level1).toBeVisible();
	await expect(checkout).toHaveCount(0);

	await page.goto(`${LIVE}/?v=membership`);
	await expect(page.getByText('Level 1. Add your email to reach level 2.')).toBeVisible();
	await expect(page.getByRole('button', { name: /^Become a citizen:/ })).toHaveCount(0);
	await page.getByRole('button', { name: 'Your journey' }).click();
	await expect(level1).toBeVisible();

	await page.goto(`${LIVE}/?v=game`);
	await expect(page.getByRole('heading', { name: 'For citizens' })).toBeVisible();
	await page.getByRole('button', { name: 'Become a citizen' }).click();
	await expect(level1).toBeVisible();
	await expect(checkout).toHaveCount(0);
});
