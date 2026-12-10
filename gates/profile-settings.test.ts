// G (I-377) Profile is a settings page: an account header, grouped sections of one-row settings,
// one row per signed-in device, and a danger zone last.
// Samuel, 2026-12-10 (screenshot): the profile was five loose cards in a narrow column, the session
// part said only "Signed in on 8 devices" (he could not tell what they were or whether agents
// counted), and the nav pill covered the last card. Now the session list is read into one row per
// device (browser and system from its user agent, the environment the session is bound to (I-304),
// signed in and last active, this device first and marked) by pure helpers in
// src/lib/profile-load.ts, run here against a fake account system; each other device signs out on
// its own (revokeSession) or all of them at once (revokeOtherSessions), never this one by surprise.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { deviceRows, loadProfile, readAgent } from '../src/lib/profile-load';

const read = (f: string) => readFileSync(f, 'utf8');
const ok = <T>(data: T) => Promise.resolve({ data, error: null });

const UA = {
	iphone:
		'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
	macChrome:
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
	winEdge:
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
	android:
		'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
	linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
	claudeApp:
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Claude/0.14.1 Chrome/130.0.0.0 Electron/33.2.0 Safari/537.36'
};

test('a user agent reads as a browser on a system', () => {
	expect(readAgent(UA.iphone)).toEqual({ browser: 'Safari', system: 'iPhone' });
	expect(readAgent(UA.macChrome)).toEqual({ browser: 'Chrome', system: 'macOS' });
	expect(readAgent(UA.winEdge)).toEqual({ browser: 'Edge', system: 'Windows' });
	expect(readAgent(UA.android)).toEqual({ browser: 'Chrome', system: 'Android' });
	expect(readAgent(UA.linuxFirefox)).toEqual({ browser: 'Firefox', system: 'Linux' });
	// The Claude app's sign-in window (an agent's approval) says so instead of 'Chrome'.
	expect(readAgent(UA.claudeApp)).toEqual({ browser: 'Claude app', system: 'macOS' });
	expect(
		readAgent(
			'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/131.0.0.0 Safari/537.36'
		)
	).toEqual({ browser: 'Chrome', system: 'Linux' });
	expect(readAgent(null)).toEqual({ browser: 'Unknown browser', system: 'unknown system' });
});

const sessions = [
	{
		id: 's1',
		token: 't1',
		userAgent: UA.macChrome,
		audience: 'maia-city:live',
		createdAt: '2026-12-01T09:00:00.000Z',
		updatedAt: '2026-12-05T10:00:00.000Z'
	},
	{
		id: 's2',
		token: 't2',
		userAgent: UA.iphone,
		audience: 'maia-city:live',
		createdAt: '2026-12-09T08:00:00.000Z',
		updatedAt: '2026-12-10T11:14:00.000Z'
	},
	{
		id: 's3',
		token: 't3',
		userAgent: UA.claudeApp,
		audience: 'maia-city:staging',
		createdAt: '2026-12-08T08:00:00.000Z',
		updatedAt: '2026-12-08T08:00:00.000Z'
	},
	{
		id: 's4',
		token: 't4',
		userAgent: UA.linuxFirefox,
		audience: 'maia-city:local',
		createdAt: '2026-12-07T08:00:00.000Z',
		updatedAt: '2026-12-09T08:00:00.000Z'
	}
];

test('one row per device: this device first, then the most recently active', () => {
	const rows = deviceRows(sessions, 's1');
	expect(rows.map((r) => r.id)).toEqual(['s1', 's2', 's4', 's3']);
	expect(rows.map((r) => r.current)).toEqual([true, false, false, false]);
	expect(rows[0]).toEqual({
		id: 's1',
		token: 't1',
		browser: 'Chrome',
		system: 'macOS',
		env: 'live',
		signedIn: '2026-12-01T09:00:00.000Z',
		lastActive: '2026-12-05T10:00:00.000Z',
		current: true
	});
	// The environment the session is bound to (I-304), in the words the board uses.
	expect(rows.map((r) => r.env)).toEqual(['live', 'live', 'local hand-off', 'next']);
	// No current id (or a list that does not hold it): nothing is marked.
	expect(deviceRows(sessions, null).some((r) => r.current)).toBe(false);
	expect(deviceRows(null, 's1')).toEqual([]);
});

test('the page loads the session list as device rows, this device marked', async () => {
	const account = {
		id: 'u1',
		name: 'Samuel',
		email: 's@example.org',
		emailVerified: true,
		createdAt: '2026-11-01T00:00:00.000Z'
	};
	const p = await loadProfile({
		getSession: () => ok({ user: account, session: { id: 's2' } }),
		listUserPasskeys: () => ok([]),
		listSessions: () => ok(sessions)
	});
	expect(p.account).toEqual(account);
	expect(p.currentSession).toBe('s2');
	expect(p.sessions.ok && p.sessions.data.map((r) => [r.id, r.current])).toEqual([
		['s2', true],
		['s4', false],
		['s3', false],
		['s1', false]
	]);
});

test('the page is grouped sections of rows with a header and a danger zone last', () => {
	// The page and the rows it renders from its parts (G-128 keeps each file under 400 lines).
	const p = ['Profile', 'ProfileAccount', 'ProfileKeys']
		.map((f) => read(`src/lib/${f}.svelte`))
		.join('\n');
	// No stack of loose cards: sections of rows.
	expect(p).not.toMatch(/<article class="card/);
	const ids = [...p.matchAll(/<section[^>]*\bid="([a-z-]+)"/g)].map((m) => m[1]);
	expect(ids).toEqual(['account', 'passkeys', 'sessions', 'danger']);
	// The account header: the initial in the hexagon, name, email, role and member since.
	expect(p).toMatch(/class="[^"]*\bhex\b/);
	expect(p).toContain('Member since');
	expect(p).toMatch(/\brole\b/);
	// A section index in the shell's left aside, as other views use it.
	expect(p).toMatch(/useShell\(/);
	// Sessions: one row per device, each other device signed out on its own, or all others.
	expect(p).toContain('authClient.revokeSession(');
	expect(p).toContain('authClient.revokeOtherSessions(');
	expect(p).not.toContain('authClient.revokeSessions(');
	expect(p).toContain('This device');
	// The last passkey cannot be removed, and the page says why in words, not a tooltip.
	expect(p).toContain('You need at least one passkey');
	// Nothing under the nav pill: the page keeps the shell's bottom room.
	expect(read('src/lib/Profile.svelte')).toMatch(/padding-bottom:\s*var\(--bar-room\)/);
});
