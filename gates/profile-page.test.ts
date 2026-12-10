// G (I-236) Your own profile page. Samuel, 2026-12-09: a link in the account menu to "the actual
// profile page with profile's name and account settings", with "all settings that are available",
// on "its own page". It has its own address (/profile/) and is drawn in the one app shell, so the
// nav pill and the shell's top bar stay (I-195, I-196). Everything on it is Better Auth's own
// endpoints on the account system (live): name, email (EmailLevel's code round trip), passkeys
// (list, rename, add, remove), sessions (sign out everywhere) and deleting the account. Typing is
// confined to one small field component, the only new file G-5 names.
import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { EXCEPTIONS, routeTitle } from '../src/lib/apps';

const read = (f: string) => readFileSync(f, 'utf8');
const markup = (s: string) =>
	s.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '');

test('the account menu links to the profile page', () => {
	const pill = read('src/lib/NavPill.svelte');
	const menu = pill.slice(pill.search(/<div\s+class="account\b[^"]*"\s+role="menu"/));
	expect(menu).toMatch(/role="menuitem"[^>]*href=\{resolve\('profile\/'\)\}[^>]*>Profile</);
});

test('/profile/ is its own address and opens the profile view in the shell', () => {
	expect(existsSync('src/routes/profile/+page.svelte')).toBe(true);
	const route = read('src/routes/profile/+page.svelte');
	expect(route).toMatch(/goto\(\s*`\$\{resolve\('\/'\)\}\?v=profile`/);
	const page = read('src/routes/+page.svelte');
	const views = page.slice(
		page.indexOf('const VIEWS'),
		page.indexOf('];', page.indexOf('const VIEWS'))
	);
	expect(views).toContain("'profile'");
	// For everyone signed in, admins and travelers alike: routed before the traveler branch.
	const at = page.indexOf("{:else if me && view === 'profile'}");
	expect(at).toBeGreaterThan(0);
	expect(at).toBeLessThan(page.indexOf('{:else if me && !isAdmin}'));
	expect(Object.keys(EXCEPTIONS)).toContain('profile');
	expect(routeTitle('profile')).toBe('Profile');
});

// I-377: the page renders its Account and Passkeys rows from its parts (G-128 keeps files short).
const PAGE = ['Profile', 'ProfileAccount', 'ProfileKeys'].map((f) => `src/lib/${f}.svelte`);
const page = () => PAGE.map(read).join('\n');

test('the page shows the name and every account setting Better Auth offers', () => {
	const p = page();
	for (const call of [
		'authClient.getSession(',
		'authClient.updateUser(',
		'authClient.passkey.listUserPasskeys(',
		'authClient.passkey.addPasskey(',
		'authClient.passkey.updatePasskey(',
		'authClient.passkey.deletePasskey(',
		'authClient.listSessions(',
		'authClient.revokeSession(',
		'authClient.revokeOtherSessions(',
		'authClient.deleteUser('
	])
		expect(p, call).toContain(call);
	// Email: the one code round trip that exists already, not a second copy.
	expect(p).toMatch(/import EmailLevel from '\.\/EmailLevel\.svelte'/);
	// After a change the next token carries it (the name in the account menu).
	expect(p).toContain('refreshToken()');
	// Deleting asks first and says what it does.
	expect(markup(p)).toMatch(/This deletes your account/);
});

test('typing lives in one field component; the profile page itself takes no input (G-5)', () => {
	const field = read('src/lib/RenameField.svelte');
	expect(field.match(/<input\b/g)).toHaveLength(1);
	expect(field).toMatch(/maxlength=\{max\}/);
	expect(page()).not.toMatch(/<input\b|<textarea\b|<select\b|contenteditable/);
	expect(page()).toMatch(/import RenameField from '\.\/RenameField\.svelte'/);
});

test('the account system lets a person delete their own account, never the last admin', () => {
	const auth = read('api/auth.ts');
	expect(auth).toMatch(/deleteUser:\s*\{\s*enabled:\s*true/);
	expect(auth).toMatch(/beforeDelete:\s*refuseLastAdmin/);
	expect(auth).toMatch(/export async function refuseLastAdmin/);
	// A name a person types is cleaned like a new account's (displayName), on every update.
	expect(auth).toMatch(/update:\s*\{\s*before:\s*async \(user\) =>/);
	expect(auth).toMatch(/displayName\(/);
});
